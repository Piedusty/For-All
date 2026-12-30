import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import {
  app,
  BaseWindow,
  clipboard,
  dialog,
  globalShortcut,
  ipcMain,
  Menu,
  nativeImage,
  nativeTheme,
  Notification,
  screen,
  session,
  shell,
  Tray,
  WebContentsView,
} from 'electron';
import { CHROME, LAYOUT_SLOT_COUNT } from '../../shared/constants';
import {
  comboToElectronAccelerator,
  DEFAULT_HOTKEYS,
  electronInputToCombo,
  matchHotkey,
} from '../../shared/hotkeys';
import {
  cloneDefaultRatios,
  computeWorkspaceLayout,
  getChromeTopHeight,
  getSingleViewportRect,
  resetDividerRatio,
  updateRatiosForPointer,
} from '../../shared/layout';
import { resolveProvider } from '../../shared/providers';
import { resolvePalette } from '../../shared/themes';
import {
  AiInstance,
  AppSettings,
  AppState,
  CustomSite,
  DividerId,
  LayoutMode,
  MemorySnapshot,
  OverlayPayload,
  PromptItem,
  Rect,
  SavedWorkspacePreset,
  ScratchpadCard,
  SnipHistoryItem,
  SplitRatios,
  ToastNotice,
  TopTab,
  WorkspaceTopTab,
} from '../../shared/types';
import { isCrostiniLinux, isWaylandOzone } from './linux-env';
import { ANTIGRAVITY_HUB_URL, LocalIntegrations } from './local-integrations';
import { MemoryGuard } from './memory-guard';
import { PersistedData, PersistenceStore } from './persistence-store';
import { openUrlInChromeApp, SessionRegistry } from './session-registry';
import { SnipService } from './snip-service';
import { ViewPool } from './view-pool';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

function defaultWorkspaceName(layout: LayoutMode): string {
  if (layout === 'dual') return 'Dual Split';
  if (layout === 'quad') return 'Quad Split';
  return 'Triple Split';
}

function isDefaultWorkspaceName(name: string): boolean {
  return /^(Dual Split|Triple Split|Quad Split|Workspace|Dual|Triple|Quad)$/i.test(
    name.trim()
  );
}

export class AppController {
  private win!: BaseWindow;
  private shellView!: WebContentsView;
  private overlayView: WebContentsView | null = null;
  private toastView: WebContentsView | null = null;
  private snipWin: BaseWindow | null = null;
  private snipView: WebContentsView | null = null;
  private tray: Tray | null = null;
  private isQuitting = false;
  private viewPool!: ViewPool;
  private sessions = new SessionRegistry();
  private store: PersistenceStore;
  private snip = new SnipService();
  private localTools = new LocalIntegrations();
  private memoryGuard = new MemoryGuard();

  private data: PersistedData;
  private lowEndActiveAtBoot: boolean;
  private globalSnipRegistered = false;
  private focusedInstanceId: string | null = null;
  private broadcastOpen = false;
  private broadcastTargets: string[] = [];
  private findBarOpen = false;
  private tabBarCollapsed = false;
  private optimizeInFlight = false;
  private isMaximized = false;
  private hotkeyRecording = false;
  private overlay: OverlayPayload = { mode: 'none' };
  private memory: MemorySnapshot = {
    totalAppMb: 0,
    privateTotalMb: 0,
    shellMb: 0,
    byInstanceId: {},
    updatedAt: 0,
  };
  private toast: ToastNotice | null = null;
  private toastTimer: NodeJS.Timeout | null = null;

  // Divider drag & smooth tween state
  private activeDrag: { workspaceId: string; dividerId: DividerId } | null = null;
  private dragTimer: NodeJS.Timeout | null = null;
  private tweenTimer: NodeJS.Timeout | null = null;
  private resizeTimer: NodeJS.Timeout | null = null;
  private settleResizeTimer: NodeJS.Timeout | null = null;
  private lateSettleResizeTimer: NodeJS.Timeout | null = null;
  private overlayIdleTimer: NodeJS.Timeout | null = null;
  private toastIdleTimer: NodeJS.Timeout | null = null;
  private lastShellBounds: Rect | null = null;
  private lastToastBounds: Rect | null = null;
  private lastSentSize: { width: number; height: number } | null = null;
  private usingPointerDrag = false;
  private hibernateCheckTimer: NodeJS.Timeout | null = null;
  private animatedBottomReserve = 0;
  private animatedFindOffset = 0;
  private animatedTopOffset: number = CHROME.TAB_BAR_HEIGHT;
  private preMaximizeBounds: Rect | null = null;
  private manualMaximized = false;
  private readonly useSystemFrame = process.platform === 'linux';
  private readonly isCrostini = isCrostiniLinux();
  private readonly isWayland = isWaylandOzone();
  private readonly traySupported = !isCrostiniLinux();
  private lastSnipTriggerAt = 0;
  private snipInFlight = false;

  constructor(store: PersistenceStore, lowEndActiveAtBoot = false) {
    this.store = store;
    this.lowEndActiveAtBoot = lowEndActiveAtBoot;
    this.data = store.load();
    this.focusedInstanceId = this.getDefaultFocusedInstance();
  }

  start(): void {
    const iconPath = this.resolveIconPath();
    const saved = this.data.windowBounds;
    const primary = screen.getPrimaryDisplay().workArea;
    const winW = Math.min(saved?.width || CHROME.DEFAULT_WINDOW_W, primary.width);
    const winH = Math.min(saved?.height || CHROME.DEFAULT_WINDOW_H, primary.height);
    let winX = saved?.x;
    let winY = saved?.y;
    if (winX !== undefined && winY !== undefined) {
      const visibleOnAnyDisplay = screen.getAllDisplays().some((d) => {
        const wa = d.workArea;
        return (
          winX! + winW > wa.x + 80 &&
          winX! < wa.x + wa.width - 80 &&
          winY! + 40 >= wa.y &&
          winY! < wa.y + wa.height - 60
        );
      });
      if (!visibleOnAnyDisplay) {
        winX = undefined;
        winY = undefined;
      }
    }

    const stripBg = this.getStripBgColor();
    // Clamp minimum window size to display workArea so scaled ChromeOS Flex laptops never clip off-screen!
    const minW = Math.max(480, Math.min(CHROME.MIN_WINDOW_W, primary.width));
    const minH = Math.max(360, Math.min(CHROME.MIN_WINDOW_H, primary.height));
    this.win = new BaseWindow({
      width: Math.max(minW, winW),
      height: Math.max(minH, winH),
      x: winX,
      y: winY,
      minWidth: minW,
      minHeight: minH,
      // Native ChromeOS/Linux window frame fixes broken maximize, snap, and drag under Sommelier!
      frame: this.useSystemFrame,
      resizable: true,
      maximizable: true,
      minimizable: true,
      title: 'For All',
      backgroundColor: stripBg,
      icon: iconPath,
    });

    if (process.platform === 'linux') {
      // Keep minimal Edit roles registered so Ctrl+C/V/X/A/Z continue working while hiding the native GTK menu bar!
      Menu.setApplicationMenu(
        Menu.buildFromTemplate([
          {
            label: 'Edit',
            submenu: [
              { role: 'undo' },
              { role: 'redo' },
              { type: 'separator' },
              { role: 'cut' },
              { role: 'copy' },
              { role: 'paste' },
              { role: 'selectAll' },
            ],
          },
        ])
      );
      this.win.setAutoHideMenuBar(true);
      this.win.removeMenu();
    }

    if (saved?.maximized) {
      this.win.maximize();
      if (process.platform === 'linux') {
        // Sommelier sometimes ignores pre-show maximize(); re-sync bounds shortly after map.
        setTimeout(() => {
          if (this.win.isDestroyed()) return;
          this.isMaximized = this.win.isMaximized();
          this.syncShellAndViews();
          this.sendContentSize();
          this.pushState();
        }, 260);
      }
    }
    this.isMaximized = this.win.isMaximized();

    const preloadPath = this.resolvePreloadPath();

    // Layer 0: Shell chrome view (Tab bar, Toolbar, Tile Headers, 6px Divider Gutters)
    this.shellView = new WebContentsView({
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    this.shellView.setBackgroundColor(stripBg);
    this.win.contentView.addChildView(this.shellView);
    const initSz = this.getSafeContentSize();
    this.shellView.setBounds({ x: 0, y: 0, width: initSz.width, height: initSz.height });
    this.lastShellBounds = { x: 0, y: 0, width: initSz.width, height: initSz.height };

    this.shellView.webContents.on('before-input-event', (event, input) => {
      this.handleShortcut(input, event);
    });

    // Pool for independent AI WebContentsViews
    this.viewPool = new ViewPool(this.win, this.sessions, {
      onInstanceUpdated: (id, patch) => {
        const inst = this.findInstance(id);
        if (!inst) return;
        let changed = false;
        for (const [k, v] of Object.entries(patch)) {
          if ((inst as unknown as Record<string, unknown>)[k] !== v) {
            changed = true;
            break;
          }
        }
        if (!changed) return;
        Object.assign(inst, patch);
        this.pushState();
        if (patch.lastTitle || patch.faviconUrl || patch.url || patch.hibernated !== undefined) {
          this.schedulePersist();
        }
      },
      onInstanceFocused: (id) => {
        this.focusedInstanceId = id;
        const inst = this.findInstance(id);
        if (inst) inst.lastActiveAt = Date.now();
        this.pushState();
      },
      onOpenExternalLinkInTab: (url) => {
        this.createWebTab(url);
      },
      onGoogleBlocked: (id, url) => {
        const inst = this.findInstance(id);
        if (!inst) return;
        inst.googleLoginBlocked = true;
        const msg =
          inst.providerId === 'gemini'
            ? 'Gemini requires Google Sign-In, which Google blocks inside embedded apps.'
            : `Google blocks "Continue with Google" inside desktop apps. Use Email / Magic Link login in ${inst.name}, or open in Chrome.`;
        this.showToast(msg, 'warning', 'Open in Chrome', url || inst.url);
        this.pushState();
      },
      onZoomStep: (id, direction) => {
        this.runNavAction(id, direction === 'in' ? 'zoomIn' : 'zoomOut');
      },
      onBeforeInputEvent: (input, event) => {
        this.handleShortcut(input, event);
      },
      getOpenExternalInTab: () => this.data.settings.openExternalLinksInTab,
    });

    this.registerIpc();
    this.bindWindowEvents();

    const shellHtml = this.resolveRendererHtml('shell.html');
    this.shellView.webContents.loadFile(shellHtml).then(() => {
      this.syncShellAndViews();
      this.pushState();
    });

    nativeTheme.on('updated', () => {
      this.applyThemeBackground();
      this.pushState();
    });

    app.on('before-quit', () => {
      this.isQuitting = true;
      this.localTools.dispose();
    });

    this.createTray(iconPath);
    this.syncGlobalHotkeys();
    this.restartMemoryGuard();
    this.hibernateCheckTimer = setInterval(() => this.runAutoHibernation(), 45_000);
  }

  private createTray(iconPath?: string): void {
    // ChromeOS Flex Crostini has no system tray; creating a hidden tray icon can trap users on window close!
    if (!iconPath || this.tray || !this.traySupported) return;
    try {
      this.tray = new Tray(iconPath);
      this.tray.setToolTip('For All — Multi-AI Workspace');
      const rebuildMenu = () => {
        if (!this.tray) return;
        this.tray.setContextMenu(
          Menu.buildFromTemplate([
            {
              label: 'Open For All',
              click: () => this.showAndFocusMainWindow(),
            },
            {
              label: `Snip Screen (${this.data.settings.hotkeys.snip})`,
              click: () => this.startSnip(),
            },
            {
              label: 'Prompt Optimizer',
              click: () => {
                this.showAndFocusMainWindow();
                this.openOverlay({ mode: 'optimizer' });
              },
            },
            {
              label: 'Optimize RAM Now',
              click: () => {
                this.optimizeMemoryNow();
              },
            },
            { type: 'separator' },
            {
              label: 'Quit For All',
              click: () => {
                this.isQuitting = true;
                this.win.close();
              },
            },
          ])
        );
      };
      rebuildMenu();
      this.tray.on('click', () => this.showAndFocusMainWindow());
      this.tray.on('right-click', rebuildMenu);
    } catch {
      // tray unavailable
    }
  }

  focusMainWindow(): void {
    this.showAndFocusMainWindow();
  }

  private showAndFocusMainWindow(): void {
    if (this.win.isDestroyed()) return;
    if (this.win.isMinimized()) this.win.restore();
    if (!this.win.isVisible()) this.win.show();
    this.win.focus();
  }

  private getStripBgColor(): string {
    return resolvePalette(
      this.data.settings.theme,
      this.data.settings.themeAppearance,
      nativeTheme.shouldUseDarkColors
    ).palette.stripBg;
  }

  private applyThemeBackground(): void {
    const bg = this.getStripBgColor();
    if (!this.win.isDestroyed()) this.win.setBackgroundColor(bg);
    if (!this.shellView.webContents.isDestroyed()) this.shellView.setBackgroundColor(bg);
  }

  private restartMemoryGuard(): void {
    const interval = this.data.settings.lowEndMode || this.isCrostini ? 15_000 : 5_000;
    this.memoryGuard.start(
      interval,
      (snapshot) => {
        this.memory = snapshot;
        for (const inst of this.data.instances) {
          inst.memoryMb = snapshot.byInstanceId[inst.id];
        }
        // Lightweight dedicated event — NEVER serialize full AppState (thumbnails/prompts) on a timer!
        if (this.shellView && !this.shellView.webContents.isDestroyed()) {
          this.shellView.webContents.send('memory:updated', snapshot);
        }
        if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
          this.overlayView.webContents.send('memory:updated', snapshot);
        }
      },
      () => this.viewPool.getActivePids(),
      () => (this.shellView.webContents.isDestroyed() ? null : this.shellView.webContents.getOSProcessId())
    );
  }

  private syncGlobalHotkeys(): void {
    globalShortcut.unregisterAll();
    this.globalSnipRegistered = false;
    if (this.hotkeyRecording) return;
    if (!this.data.settings.globalSnipHotkey) return;
    const combo = this.data.settings.hotkeys.snip || DEFAULT_HOTKEYS.snip;
    try {
      const accel = comboToElectronAccelerator(combo);
      const ok = globalShortcut.register(accel, () => {
        // Trigger Lightshot-style capture directly over whatever app is currently on screen!
        this.startSnip();
      });
      this.globalSnipRegistered = Boolean(ok && globalShortcut.isRegistered(accel));
    } catch {
      this.globalSnipRegistered = false;
    }
  }

  private disposeHelperView(which: 'overlay' | 'toast'): void {
    if (which === 'overlay' && this.overlayView) {
      try {
        if (!this.win.isDestroyed() && this.win.contentView.children.includes(this.overlayView)) {
          this.win.contentView.removeChildView(this.overlayView);
        }
        if (!this.overlayView.webContents.isDestroyed()) {
          this.overlayView.webContents.close({ waitForBeforeUnload: false });
        }
      } catch {
        // ignore
      }
      this.overlayView = null;
    }
    if (which === 'toast' && this.toastView) {
      try {
        if (!this.win.isDestroyed() && this.win.contentView.children.includes(this.toastView)) {
          this.win.contentView.removeChildView(this.toastView);
        }
        if (!this.toastView.webContents.isDestroyed()) {
          this.toastView.webContents.close({ waitForBeforeUnload: false });
        }
      } catch {
        // ignore
      }
      this.toastView = null;
    }
  }

  private async optimizeMemoryNow(): Promise<{
    freedMb: number;
    hibernatedCount: number;
    afterMb: number;
  }> {
    if (this.optimizeInFlight) {
      const cur = this.memory.privateTotalMb || this.memory.totalAppMb;
      return { freedMb: 0, hibernatedCount: 0, afterMb: cur };
    }
    this.optimizeInFlight = true;
    try {
      const getShellPid = () =>
        this.shellView.webContents.isDestroyed() ? null : this.shellView.webContents.getOSProcessId();
      const before = this.memoryGuard.getSnapshotNow(
        () => this.viewPool.getActivePids(),
        getShellPid
      );
      const beforePids = new Set(this.viewPool.getActivePids().map((p) => p.pid));
      const beforeMb = before.privateTotalMb || before.totalAppMb;

      // 1. Hibernate all hidden/background AI views + sweep any orphaned views in ViewPool
      const visible = this.getVisibleInstanceIds();
      let hibernatedCount = 0;
      const disposedPids: number[] = [];
      for (const inst of this.data.instances) {
        if (!visible.has(inst.id)) {
          const existingView = this.viewPool.get(inst.id);
          if (existingView && !existingView.webContents.isDestroyed()) {
            const pid = existingView.webContents.getOSProcessId();
            if (pid > 0) disposedPids.push(pid);
          }
          if (!inst.hibernated || existingView) {
            this.viewPool.disposeView(inst.id);
            if (!inst.hibernated) hibernatedCount++;
            inst.hibernated = true;
            inst.isLoading = false;
            inst.audioPlaying = false;
            inst.memoryMb = undefined;
          }
        }
      }
      hibernatedCount += this.viewPool.disposeAllExcept(visible);

      // 2. Destroy hidden overlay renderer (keep toastView alive if we're about to show the result toast immediately!)
      if (this.overlay.mode === 'none') {
        if (this.overlayIdleTimer) {
          clearTimeout(this.overlayIdleTimer);
          this.overlayIdleTimer = null;
        }
        this.disposeHelperView('overlay');
      }

      // 3. Flush storage & purge HTTP + V8 bytecode caches across defaultSession and every active partition
      const sessionsToClean = new Set<Electron.Session>([session.defaultSession]);
      for (const inst of this.data.instances) {
        try {
          sessionsToClean.add(session.fromPartition(inst.partition));
        } catch {
          // ignore
        }
      }
      for (const ses of sessionsToClean) {
        try {
          ses.flushStorageData();
          await ses.clearCache();
          if (typeof ses.clearCodeCaches === 'function') {
            await ses.clearCodeCaches({});
          }
        } catch {
          // ignore cache clear failure
        }
      }

      // 4. Optional GC hook if exposed
      if (typeof (global as { gc?: () => void }).gc === 'function') {
        try {
          (global as { gc: () => void }).gc();
        } catch {
          // ignore
        }
      }

      // 5. Wait up to 1.2s for disposed renderer PIDs to actually exit so the OS reclaims RAM before re-measuring
      const waitEnd = Date.now() + (disposedPids.length > 0 ? 1200 : 350);
      while (Date.now() < waitEnd) {
        await new Promise((r) => setTimeout(r, 150));
        if (disposedPids.length === 0) break;
        const alivePids = new Set(app.getAppMetrics().map((m) => m.pid));
        const stillAlive = disposedPids.some((pid) => beforePids.has(pid) && alivePids.has(pid));
        if (!stillAlive) break;
      }

      const after = this.memoryGuard.getSnapshotNow(
        () => this.viewPool.getActivePids(),
        getShellPid
      );
      this.memory = after;
      for (const inst of this.data.instances) {
        inst.memoryMb = after.byInstanceId[inst.id];
      }
      const afterMb = after.privateTotalMb || after.totalAppMb;
      const freedMb = Math.max(0, beforeMb - afterMb);
      const msg =
        hibernatedCount > 0
          ? `RAM optimized: ${beforeMb} → ${afterMb} MB (−${freedMb} MB · slept ${hibernatedCount} hidden tab${hibernatedCount === 1 ? '' : 's'}, purged caches).`
          : freedMb > 0
            ? `RAM optimized: ${beforeMb} → ${afterMb} MB (−${freedMb} MB · purged HTTP & code caches).`
            : `RAM optimized: ${afterMb} MB (purged HTTP & code caches; active pane${visible.size === 1 ? '' : 's'} kept live).`;
      this.showToast(msg, 'success');
      if (this.shellView && !this.shellView.webContents.isDestroyed()) {
        this.shellView.webContents.send('memory:updated', after);
      }
      if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
        this.overlayView.webContents.send('memory:updated', after);
      }
      this.pushState();
      this.schedulePersist();
      return { freedMb, hibernatedCount, afterMb };
    } finally {
      this.optimizeInFlight = false;
    }
  }

  private resolveIconPath(): string | undefined {
    const iconFile = process.platform === 'win32' ? 'for-all.ico' : 'icon-256.png';
    const candidates = [
      // Packaged installer location (outside app.asar so Tray & Notification can read it natively)
      process.resourcesPath ? path.join(process.resourcesPath, 'icons', iconFile) : '',
      path.resolve(__dirname, `../../../../assets/icons/${iconFile}`),
      path.resolve(process.cwd(), `assets/icons/${iconFile}`),
    ].filter(Boolean);
    return candidates.find((p) => fs.existsSync(p));
  }

  private showOsNotification(title: string, body: string): void {
    if (!Notification.isSupported()) return;
    try {
      const iconPath = this.resolveIconPath();
      new Notification({
        title,
        body,
        icon: iconPath,
      }).show();
    } catch {
      // ignore OS notification failure
    }
  }

  private resolvePreloadPath(): string {
    return path.resolve(__dirname, '../preload/index.js');
  }

  private resolveRendererHtml(name: string): string {
    return path.resolve(__dirname, '../../../renderer', name);
  }

  private ensureOverlayView(): WebContentsView {
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      return this.overlayView;
    }
    this.overlayView = new WebContentsView({
      webPreferences: {
        preload: this.resolvePreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    this.overlayView.setBackgroundColor('#00000000');
    this.overlayView.webContents.on('before-input-event', (event, input) => {
      this.handleShortcut(input, event);
    });
    const overlayHtml = this.resolveRendererHtml('overlay.html');
    this.overlayView.webContents.loadFile(overlayHtml).catch(() => {});
    this.overlayView.webContents.once('did-finish-load', () => {
      this.pushState();
    });
    return this.overlayView;
  }

  private ensureToastView(): WebContentsView {
    if (this.toastView && !this.toastView.webContents.isDestroyed()) {
      return this.toastView;
    }
    this.toastView = new WebContentsView({
      webPreferences: {
        preload: this.resolvePreloadPath(),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: false,
      },
    });
    this.toastView.setBackgroundColor(
      process.platform === 'linux' &&
        (this.data.settings.softwareRendering ||
          process.env.FOR_ALL_SOFTWARE === '1' ||
          process.argv.includes('--disable-gpu'))
        ? this.getStripBgColor()
        : '#00000000'
    );
    const toastHtml = this.resolveRendererHtml('toast.html');
    this.toastView.webContents.loadFile(toastHtml).catch(() => {});
    this.toastView.webContents.once('did-finish-load', () => {
      this.pushState();
    });
    return this.toastView;
  }

  private scheduleHelperDispose(which: 'overlay' | 'toast'): void {
    if (this.data.settings.lowEndMode) {
      this.disposeHelperView(which);
      return;
    }
    if (process.platform !== 'linux') return;
    // Reuse warm helper renderers briefly on Linux/Crostini to eliminate 5s spawn/teardown CPU spikes!
    if (which === 'overlay') {
      if (this.overlayIdleTimer) clearTimeout(this.overlayIdleTimer);
      this.overlayIdleTimer = setTimeout(() => {
        this.overlayIdleTimer = null;
        if (this.overlay.mode === 'none') this.disposeHelperView('overlay');
      }, 45_000);
    } else {
      if (this.toastIdleTimer) clearTimeout(this.toastIdleTimer);
      this.toastIdleTimer = setTimeout(() => {
        this.toastIdleTimer = null;
        if (!this.toast) this.disposeHelperView('toast');
      }, 60_000);
    }
  }

  private cancelHelperDispose(which: 'overlay' | 'toast'): void {
    if (which === 'overlay' && this.overlayIdleTimer) {
      clearTimeout(this.overlayIdleTimer);
      this.overlayIdleTimer = null;
    }
    if (which === 'toast' && this.toastIdleTimer) {
      clearTimeout(this.toastIdleTimer);
      this.toastIdleTimer = null;
    }
  }

  private scheduleBoundsSync(settleToo = false): void {
    if (this.resizeTimer) clearTimeout(this.resizeTimer);
    if (this.settleResizeTimer) {
      clearTimeout(this.settleResizeTimer);
      this.settleResizeTimer = null;
    }
    if (this.lateSettleResizeTimer) {
      clearTimeout(this.lateSettleResizeTimer);
      this.lateSettleResizeTimer = null;
    }
    const delay = process.platform === 'linux' ? 35 : 16;
    this.resizeTimer = setTimeout(() => {
      this.resizeTimer = null;
      this.syncShellAndViews();
      this.sendContentSize();
      this.saveWindowBounds();
    }, delay);

    if (settleToo || process.platform === 'linux') {
      // Multi-pass settle fixes Sommelier/Wayland firing 'resize'/'maximize' before geometry settles!
      this.settleResizeTimer = setTimeout(() => {
        this.settleResizeTimer = null;
        if (!this.win.isDestroyed()) {
          this.syncShellAndViews();
          this.sendContentSize();
        }
      }, 180);
      if (process.platform === 'linux') {
        this.lateSettleResizeTimer = setTimeout(() => {
          this.lateSettleResizeTimer = null;
          if (!this.win.isDestroyed()) {
            this.syncShellAndViews();
            this.sendContentSize();
          }
        }, 420);
      }
    }
  }

  private getSafeContentSize(): { width: number; height: number } {
    const cb = this.win.getContentBounds();
    return {
      width: Math.max(200, Math.round(cb.width)),
      height: Math.max(200, Math.round(cb.height)),
    };
  }

  private bindWindowEvents(): void {
    this.win.on('resize', () => {
      this.scheduleBoundsSync(false);
    });

    this.win.on('move', () => {
      this.saveWindowBounds();
    });

    this.win.on('maximize', () => {
      this.isMaximized = true;
      this.manualMaximized = true;
      this.scheduleBoundsSync(true);
      this.pushState();
    });

    this.win.on('unmaximize', () => {
      this.isMaximized = false;
      this.manualMaximized = false;
      this.scheduleBoundsSync(true);
      this.pushState();
    });

    this.win.on('restore', () => {
      this.scheduleBoundsSync(true);
    });

    this.win.on('enter-full-screen', () => {
      this.scheduleBoundsSync(true);
    });

    this.win.on('leave-full-screen', () => {
      this.scheduleBoundsSync(true);
    });

    this.win.on('blur', () => {
      if (this.activeDrag) this.finishDividerDrag();
    });

    this.win.on('close', (e) => {
      if (!this.isQuitting && this.data.settings.minimizeToTray && this.tray && this.traySupported) {
        e.preventDefault();
        this.win.hide();
        // Low-end optimization: release hidden helper renderers when tucked in tray
        if (this.data.settings.lowEndMode) {
          this.disposeHelperView('overlay');
          this.disposeHelperView('toast');
        }
      }
    });

    this.win.on('closed', () => {
      this.stopTween();
      this.finishDividerDrag();
      this.closeSnipWindow();
      this.memoryGuard.stop();
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      if (this.settleResizeTimer) clearTimeout(this.settleResizeTimer);
      if (this.lateSettleResizeTimer) clearTimeout(this.lateSettleResizeTimer);
      if (this.overlayIdleTimer) clearTimeout(this.overlayIdleTimer);
      if (this.toastIdleTimer) clearTimeout(this.toastIdleTimer);
      if (this.hibernateCheckTimer) clearInterval(this.hibernateCheckTimer);
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this.tray) {
        this.tray.destroy();
        this.tray = null;
      }
      this.store.saveNow(this.data);
      this.localTools.dispose();
      this.viewPool.disposeAll();
      this.disposeHelperView('overlay');
      this.disposeHelperView('toast');
      if (!this.shellView.webContents.isDestroyed()) {
        this.shellView.webContents.close({ waitForBeforeUnload: false });
      }
    });
  }

  private saveWindowBounds(): void {
    if (this.win.isDestroyed()) return;
    const maximized = this.win.isMaximized() || this.manualMaximized;
    const b: { x?: number; y?: number; width: number; height: number } = maximized
      ? this.data.windowBounds ||
        this.preMaximizeBounds || {
          width: CHROME.DEFAULT_WINDOW_W,
          height: CHROME.DEFAULT_WINDOW_H,
        }
      : this.win.getBounds();
    if (b) {
      this.data.windowBounds = {
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        maximized,
      };
      this.schedulePersist(400);
    }
  }

  private sendContentSize(): void {
    if (this.win.isDestroyed() || this.shellView.webContents.isDestroyed()) return;
    const { width, height } = this.getSafeContentSize();
    if (
      this.lastSentSize &&
      this.lastSentSize.width === width &&
      this.lastSentSize.height === height
    ) {
      return;
    }
    this.lastSentSize = { width, height };
    this.shellView.webContents.send('window:resized', { width, height });
  }

  private getActiveTopTab(): TopTab | undefined {
    return (
      this.data.topTabs.find((t) => t.id === this.data.activeTopTabId) ||
      this.data.topTabs[0]
    );
  }

  private findInstance(id: string | null | undefined): AiInstance | undefined {
    if (!id) return undefined;
    return this.data.instances.find((i) => i.id === id);
  }

  private getDefaultFocusedInstance(): string | null {
    const active = this.getActiveTopTab();
    if (!active) return this.data.instances[0]?.id ?? null;
    if (active.kind === 'single') return active.instanceId;
    return active.slotInstanceIds.find((x): x is string => Boolean(x)) ?? null;
  }

  private getVisibleInstanceIds(): Set<string> {
    const set = new Set<string>();
    const active = this.getActiveTopTab();
    if (!active) return set;
    if (active.kind === 'single') {
      set.add(active.instanceId);
    } else {
      const count = LAYOUT_SLOT_COUNT[active.layout];
      for (const id of active.slotInstanceIds.slice(0, count)) {
        if (id) set.add(id);
      }
    }
    return set;
  }

  private getState(includeSnipThumbs = false): AppState {
    // Strip heavy base64 PNG thumbnails unless History overlay is actively open (huge IPC speedup!)
    const snipHistory = includeSnipThumbs
      ? this.data.snipHistory
      : this.data.snipHistory.map((s) => ({ ...s, thumbDataUrl: '' }));
    return {
      instances: this.data.instances,
      topTabs: this.data.topTabs,
      activeTopTabId: this.data.activeTopTabId,
      focusedInstanceId: this.focusedInstanceId,
      presets: this.data.presets,
      customSites: this.data.customSites,
      customPrompts: this.data.customPrompts,
      recentPrompts: this.data.recentPrompts,
      snipHistory,
      scratchpadCards: this.data.scratchpadCards,
      scratchpadNotes: this.data.scratchpadNotes,
      settings: this.data.settings,
      systemPrefersDark: nativeTheme.shouldUseDarkColors,
      broadcastOpen: this.broadcastOpen,
      broadcastTargets: this.broadcastTargets,
      isMaximized: this.isMaximized,
      overlay: this.overlay,
      memory: this.memory,
      toast: this.toast,
      chromeAvailable: this.sessions.isChromeAvailable(),
      findBarOpen: this.findBarOpen,
      tabBarCollapsed: this.tabBarCollapsed,
      globalSnipRegistered: this.globalSnipRegistered,
      lowEndActiveAtBoot: this.lowEndActiveAtBoot,
      useSystemFrame: this.useSystemFrame,
      traySupported: this.traySupported,
      isCrostini: this.isCrostini,
    };
  }

  private pushState(): void {
    const leanState = this.getState(false);
    if (this.shellView && !this.shellView.webContents.isDestroyed()) {
      this.shellView.webContents.send('state:changed', leanState);
    }
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      const overlayState =
        this.overlay.mode === 'history' ? this.getState(true) : leanState;
      this.overlayView.webContents.send('state:changed', overlayState);
    }
    if (this.toastView && !this.toastView.webContents.isDestroyed()) {
      this.toastView.webContents.send('state:changed', leanState);
    }
  }

  private schedulePersist(delayMs = 250): void {
    this.store.scheduleSave(this.data, delayMs);
  }

  private showToast(
    message: string,
    tone: ToastNotice['tone'] = 'info',
    actionLabel?: string,
    actionUrl?: string
  ): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.cancelHelperDispose('toast');
    this.toast = { id: makeId('toast'), message, tone, actionLabel, actionUrl };
    this.syncShellAndViews();
    this.pushState();
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.syncShellAndViews();
      this.scheduleHelperDispose('toast');
      this.pushState();
    }, tone === 'warning' ? 9000 : 5000);
  }

  private isFluidEnabled(): boolean {
    // Skip 60Hz Main-process setBounds tweens only on Crostini (Sommelier round-trips stutter badly)
    if (this.isCrostini) return false;
    return Boolean(this.data.settings.animations && !this.data.settings.lowEndMode);
  }

  private stopTween(): void {
    if (this.tweenTimer) {
      clearInterval(this.tweenTimer);
      this.tweenTimer = null;
    }
  }

  private applyAnimatedBounds(
    bottomReserve: number,
    findOffset: number,
    tabBarHeight: number = this.tabBarCollapsed ? 0 : CHROME.TAB_BAR_HEIGHT
  ): void {
    if (this.win.isDestroyed()) return;
    const { width: contentW, height: contentH } = this.getSafeContentSize();
    const active = this.getActiveTopTab();
    if (!active) return;

    const clampedTabH = Math.max(0, Math.round(tabBarHeight));
    const top = clampedTabH + CHROME.TOOLBAR_HEIGHT + Math.round(findOffset);

    if (active.kind === 'single') {
      const inst = this.findInstance(active.instanceId);
      const v = inst ? this.viewPool.get(inst.id) : undefined;
      if (v) {
        v.setBounds({
          x: 0,
          y: top,
          width: Math.max(100, contentW),
          height: Math.max(100, contentH - top),
        });
      }
      return;
    }

    const usableH = Math.max(180, contentH - top - Math.round(bottomReserve));
    const staticTop = getChromeTopHeight(this.tabBarCollapsed) + (findOffset > 20 ? 40 : 0);
    // Keep internal usableH exact so multi-row split heights never stretch mid-tween
    const computed = computeWorkspaceLayout(
      contentW,
      staticTop + usableH,
      active.layout,
      active.ratios,
      false,
      findOffset > 20,
      this.tabBarCollapsed
    );
    const deltaTop = top - staticTop;
    const count = LAYOUT_SLOT_COUNT[active.layout];
    for (let i = 0; i < count; i++) {
      const id = active.slotInstanceIds[i];
      if (!id) continue;
      const v = this.viewPool.get(id);
      if (v && computed.slots[i]) {
        const r = computed.slots[i].webRect;
        v.setBounds({
          x: r.x,
          y: r.y + deltaTop,
          width: r.width,
          height: r.height,
        });
      }
    }
  }

  private animateChromeBars(
    targetBottom: number,
    targetFind: number,
    targetTabBarHeight: number = this.tabBarCollapsed ? 0 : CHROME.TAB_BAR_HEIGHT
  ): void {
    this.stopTween();
    const startBottom = this.animatedBottomReserve;
    const startFind = this.animatedFindOffset;
    const startTabH = this.animatedTopOffset;
    if (
      !this.isFluidEnabled() ||
      (startBottom === targetBottom && startFind === targetFind && startTabH === targetTabBarHeight)
    ) {
      this.animatedBottomReserve = targetBottom;
      this.animatedFindOffset = targetFind;
      this.animatedTopOffset = targetTabBarHeight;
      this.syncShellAndViews();
      return;
    }

    const startTime = Date.now();
    const duration = startTabH !== targetTabBarHeight ? 260 : 220;
    this.tweenTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startTime) / duration);
      // easeOutCubic — tracks --ease-fluid closely so native views stay locked beneath the toolbar
      const ease = 1 - Math.pow(1 - t, 3);
      this.animatedBottomReserve = startBottom + (targetBottom - startBottom) * ease;
      this.animatedFindOffset = startFind + (targetFind - startFind) * ease;
      this.animatedTopOffset = startTabH + (targetTabBarHeight - startTabH) * ease;
      this.applyAnimatedBounds(
        this.animatedBottomReserve,
        this.animatedFindOffset,
        this.animatedTopOffset
      );
      if (t >= 1) {
        this.stopTween();
        this.animatedBottomReserve = targetBottom;
        this.animatedFindOffset = targetFind;
        this.animatedTopOffset = targetTabBarHeight;
        this.syncShellAndViews();
      }
    }, 16);
  }

  private animateResetDivider(ws: WorkspaceTopTab, dividerId: DividerId): void {
    this.stopTween();
    const targetRatios = resetDividerRatio(ws.ratios, dividerId);
    if (!this.isFluidEnabled()) {
      ws.ratios = targetRatios;
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
      return;
    }

    const from = structuredClone(ws.ratios);
    const startTime = Date.now();
    const duration = 220;
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    this.tweenTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startTime) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      ws.ratios = {
        dual: { x: lerp(from.dual.x, targetRatios.dual.x, ease) },
        'triple-cols': {
          x1: lerp(from['triple-cols'].x1, targetRatios['triple-cols'].x1, ease),
          x2: lerp(from['triple-cols'].x2, targetRatios['triple-cols'].x2, ease),
        },
        'triple-main-right': {
          x: lerp(from['triple-main-right'].x, targetRatios['triple-main-right'].x, ease),
          yRight: lerp(from['triple-main-right'].yRight, targetRatios['triple-main-right'].yRight, ease),
        },
        quad: {
          x: lerp(from.quad.x, targetRatios.quad.x, ease),
          y: lerp(from.quad.y, targetRatios.quad.y, ease),
        },
      };
      if (!this.win.isDestroyed()) {
        const { width: cw, height: ch } = this.getSafeContentSize();
        const computed = computeWorkspaceLayout(
          cw,
          ch,
          ws.layout,
          ws.ratios,
          this.broadcastOpen,
          this.findBarOpen,
          this.tabBarCollapsed
        );
        const count = LAYOUT_SLOT_COUNT[ws.layout];
        for (let i = 0; i < count; i++) {
          const id = ws.slotInstanceIds[i];
          if (!id) continue;
          if (computed.slots[i]) this.viewPool.setViewBounds(id, computed.slots[i].webRect);
        }
        if (!this.shellView.webContents.isDestroyed()) {
          this.shellView.webContents.send('layout:liveRatios', {
            workspaceId: ws.id,
            ratios: ws.ratios,
          });
        }
      }
      if (t >= 1) {
        this.stopTween();
        ws.ratios = targetRatios;
        this.syncShellAndViews();
        this.pushState();
        this.schedulePersist();
      }
    }, 16);
  }

  private saveSnipToHistory(img: Electron.NativeImage): void {
    try {
      const dir = path.join(app.getPath('userData'), 'snip-history');
      fs.mkdirSync(dir, { recursive: true });
      const id = makeId('snip');
      const filePath = path.join(dir, `${id}.png`);
      fs.writeFileSync(filePath, img.toPNG());
      const fullSize = img.getSize();
      const thumb = img.resize({
        width: Math.min(280, fullSize.width),
        quality: 'good',
      });
      const item: SnipHistoryItem = {
        id,
        createdAt: Date.now(),
        width: fullSize.width,
        height: fullSize.height,
        filePath,
        thumbDataUrl: thumb.toDataURL(),
      };
      this.data.snipHistory.unshift(item);
      // Trim older items and delete their PNG files from disk
      while (this.data.snipHistory.length > 10) {
        const dropped = this.data.snipHistory.pop();
        if (dropped?.filePath && fs.existsSync(dropped.filePath)) {
          try { fs.unlinkSync(dropped.filePath); } catch { /* ignore */ }
        }
      }
      this.schedulePersist();
    } catch {
      // non-fatal
    }
  }

  private syncShellAndViews(): void {
    if (this.win.isDestroyed()) return;
    this.animatedBottomReserve = this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0;
    this.animatedFindOffset = this.findBarOpen ? 40 : 0;
    this.animatedTopOffset = this.tabBarCollapsed ? 0 : CHROME.TAB_BAR_HEIGHT;
    const { width: contentW, height: contentH } = this.getSafeContentSize();
    if (
      !this.lastShellBounds ||
      this.lastShellBounds.width !== contentW ||
      this.lastShellBounds.height !== contentH
    ) {
      this.shellView.setBounds({ x: 0, y: 0, width: contentW, height: contentH });
      this.lastShellBounds = { x: 0, y: 0, width: contentW, height: contentH };
    }

    const active = this.getActiveTopTab();
    const visibleTargets: Array<{ instance: AiInstance; rect: Rect }> = [];

    if (active?.kind === 'single') {
      const inst = this.findInstance(active.instanceId);
      if (inst && !inst.hibernated) {
        inst.lastActiveAt = Date.now();
        visibleTargets.push({
          instance: inst,
          rect: getSingleViewportRect(contentW, contentH, this.findBarOpen, this.tabBarCollapsed),
        });
      }
    } else if (active?.kind === 'workspace') {
      const computed = computeWorkspaceLayout(
        contentW,
        contentH,
        active.layout,
        active.ratios,
        this.broadcastOpen,
        this.findBarOpen,
        this.tabBarCollapsed
      );
      const count = LAYOUT_SLOT_COUNT[active.layout];
      for (let i = 0; i < count; i++) {
        const id = active.slotInstanceIds[i];
        const inst = this.findInstance(id);
        if (inst && !inst.hibernated && computed.slots[i]) {
          inst.lastActiveAt = Date.now();
          visibleTargets.push({
            instance: inst,
            rect: computed.slots[i].webRect,
          });
        }
      }
    }

    let topmostOverlay: WebContentsView | null = null;
    if (this.overlay.mode !== 'none') {
      topmostOverlay = this.ensureOverlayView();
      topmostOverlay.setBounds({ x: 0, y: 0, width: contentW, height: contentH });
    } else if (
      this.overlayView &&
      !this.overlayView.webContents.isDestroyed() &&
      this.win.contentView.children.includes(this.overlayView)
    ) {
      this.win.contentView.removeChildView(this.overlayView);
    }

    this.viewPool.applyLayout(visibleTargets, topmostOverlay);

    // Layer Topmost: dedicated floating toastView so messages never hide behind native AI WebContentsViews
    if (this.toast) {
      const tv = this.ensureToastView();
      const tw = Math.min(680, Math.max(300, contentW - 28));
      const th = contentW < 620 ? 92 : 76;
      const tx = Math.round((contentW - tw) / 2);
      const bottomOffset = this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT + 12 : 16;
      const ty = Math.max(getChromeTopHeight(this.tabBarCollapsed) + 4, contentH - th - bottomOffset);
      if (
        !this.lastToastBounds ||
        this.lastToastBounds.x !== tx ||
        this.lastToastBounds.y !== ty ||
        this.lastToastBounds.width !== tw ||
        this.lastToastBounds.height !== th
      ) {
        tv.setBounds({ x: tx, y: ty, width: tw, height: th });
        this.lastToastBounds = { x: tx, y: ty, width: tw, height: th };
      }
      this.win.contentView.addChildView(tv);
    } else if (
      this.toastView &&
      !this.toastView.webContents.isDestroyed() &&
      this.win.contentView.children.includes(this.toastView)
    ) {
      this.win.contentView.removeChildView(this.toastView);
    }
  }

  private runAutoHibernation(): void {
    const mins = this.data.settings.lowEndMode
      ? Math.min(this.data.settings.hibernateAfterMinutes || 5, 5)
      : this.data.settings.hibernateAfterMinutes;
    if (!mins || mins <= 0) return;
    const cutoff = Date.now() - mins * 60_000;
    const visible = this.getVisibleInstanceIds();
    let changed = false;
    for (const inst of this.data.instances) {
      if (!visible.has(inst.id) && !inst.hibernated && inst.lastActiveAt < cutoff) {
        if (this.viewPool.has(inst.id)) {
          this.viewPool.disposeView(inst.id);
        }
        inst.hibernated = true;
        inst.isLoading = false;
        inst.audioPlaying = false;
        inst.memoryMb = undefined;
        changed = true;
      }
    }
    if (changed) {
      this.pushState();
      this.schedulePersist();
    }
  }

  private isInstanceReferenced(instanceId: string): boolean {
    return this.data.topTabs.some((t) =>
      t.kind === 'single'
        ? t.instanceId === instanceId
        : t.slotInstanceIds.includes(instanceId)
    );
  }

  private cleanupOrphanInstances(): void {
    const kept: AiInstance[] = [];
    for (const inst of this.data.instances) {
      if (this.isInstanceReferenced(inst.id)) {
        kept.push(inst);
      } else {
        this.viewPool.disposeView(inst.id);
      }
    }
    this.data.instances = kept;
  }

  private handleShortcut(input: Electron.Input, event: Electron.Event): void {
    if (input.type !== 'keyDown') return;
    if (this.hotkeyRecording) return;
    if (input.isAutoRepeat) return;

    const ctrl = input.control || input.meta;
    const shift = input.shift;
    const key = input.key.toLowerCase();

    if (key === 'escape') {
      if (this.activeDrag) {
        event.preventDefault();
        this.finishDividerDrag();
        return;
      }
      if (this.overlay.mode !== 'none') {
        event.preventDefault();
        this.closeOverlay();
        return;
      }
      if (this.findBarOpen) {
        event.preventDefault();
        this.findBarOpen = false;
        this.syncShellAndViews();
        this.pushState();
        return;
      }
    }

    if (key === 'f5' && !ctrl) {
      event.preventDefault();
      if (this.focusedInstanceId) this.runNavAction(this.focusedInstanceId, 'reload');
      return;
    }

    const combo = electronInputToCombo(input);
    const matched = matchHotkey(combo, this.data.settings.hotkeys);
    if (matched) {
      event.preventDefault();
      switch (matched) {
        case 'commandPalette':
          this.openOverlay({ mode: this.overlay.mode === 'command-palette' ? 'none' : 'command-palette' });
          return;
        case 'newTab':
          this.openOverlay({ mode: 'launcher' });
          return;
        case 'closeTab':
          if (this.data.activeTopTabId) this.closeTopTab(this.data.activeTopTabId);
          return;
        case 'prompts':
          this.openOverlay({ mode: this.overlay.mode === 'prompts' ? 'none' : 'prompts' });
          return;
        case 'promptOptimizer':
          this.openOverlay({ mode: this.overlay.mode === 'optimizer' ? 'none' : 'optimizer' });
          return;
        case 'history':
          this.openOverlay({ mode: this.overlay.mode === 'history' ? 'none' : 'history' });
          return;
        case 'scratchpad':
          this.openOverlay({ mode: this.overlay.mode === 'scratchpad' ? 'none' : 'scratchpad' });
          return;
        case 'snip':
          // On Wayland, globalShortcut.register() may report true without firing for focused keys; debounce prevents double trigger.
          if (!this.globalSnipRegistered || this.isWayland) this.startSnip();
          return;
        case 'find':
          this.findBarOpen = !this.findBarOpen;
          this.pushState();
          this.animateChromeBars(this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0, this.findBarOpen ? 40 : 0);
          return;
        case 'broadcast': {
          const active = this.getActiveTopTab();
          if (active?.kind === 'workspace') this.toggleBroadcastBar();
          return;
        }
        case 'reload':
          if (this.focusedInstanceId) this.runNavAction(this.focusedInstanceId, 'reload');
          return;
        case 'modeSingle':
          this.switchModeQuick('single');
          return;
        case 'modeDual':
          this.switchModeQuick('dual');
          return;
        case 'modeTriple':
          this.switchModeQuick(this.data.settings.defaultTripleLayout);
          return;
        case 'modeQuad':
          this.switchModeQuick('quad');
          return;
      }
    }

    if (!ctrl) return;
    if (key === '=' || key === '+') {
      event.preventDefault();
      if (this.focusedInstanceId) this.runNavAction(this.focusedInstanceId, 'zoomIn');
    } else if (key === '-' || key === '_') {
      event.preventDefault();
      if (this.focusedInstanceId) this.runNavAction(this.focusedInstanceId, 'zoomOut');
    } else if (key === '0' && !shift) {
      event.preventDefault();
      if (this.focusedInstanceId) this.runNavAction(this.focusedInstanceId, 'zoomReset');
    } else if (key === 'tab') {
      event.preventDefault();
      this.cycleTabs(shift ? -1 : 1);
    } else if (!shift && /^[1-9]$/.test(key)) {
      event.preventDefault();
      const idx = parseInt(key, 10) - 1;
      const target = this.data.topTabs[idx];
      if (target) this.activateTopTab(target.id);
    }
  }

  private cycleTabs(delta: number): void {
    const len = this.data.topTabs.length;
    if (len < 2) return;
    const idx = this.data.topTabs.findIndex((t) => t.id === this.data.activeTopTabId);
    const next = (idx + delta + len) % len;
    this.activateTopTab(this.data.topTabs[next].id);
  }

  private createInstanceRecord(
    providerId: string,
    opts?: { accountLabel?: string; url?: string; name?: string; separateAccount?: boolean }
  ): AiInstance {
    const provider = resolveProvider(providerId, this.data.customSites);
    const id = makeId(`inst-${providerId}`);
    const partition = opts?.separateAccount
      ? `persist:acct-${crypto.randomBytes(6).toString('hex')}`
      : `persist:provider-${providerId}`;
    const name = opts?.name || provider?.name || 'Web';
    const url = opts?.url || provider?.webUrl || 'https://duckduckgo.com/';
    const inst: AiInstance = {
      id,
      providerId: provider ? provider.id : 'web',
      name,
      partition,
      accountLabel: opts?.accountLabel,
      url,
      lastTitle: opts?.accountLabel ? `${name} (${opts.accountLabel})` : name,
      accent: provider?.accent || '#C58B5D',
      zoomFactor: 1,
      hibernated: false,
      isLoading: false,
      audioPlaying: false,
      muted: false,
      canGoBack: false,
      canGoForward: false,
      lastActiveAt: Date.now(),
    };
    this.data.instances.push(inst);
    return inst;
  }

  private createAiTab(
    providerId: string,
    opts?: {
      accountLabel?: string;
      assignWorkspaceSlot?: { workspaceId: string; slotIndex: number };
      url?: string;
      name?: string;
    }
  ): string {
    const inst = this.createInstanceRecord(providerId, {
      accountLabel: opts?.accountLabel,
      url: opts?.url,
      name: opts?.name,
      separateAccount: Boolean(opts?.accountLabel),
    });

    if (opts?.assignWorkspaceSlot) {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab =>
          t.id === opts.assignWorkspaceSlot!.workspaceId && t.kind === 'workspace'
      );
      const slotIdx = opts.assignWorkspaceSlot.slotIndex;
      if (ws && Number.isInteger(slotIdx) && slotIdx >= 0 && slotIdx < LAYOUT_SLOT_COUNT[ws.layout]) {
        ws.slotInstanceIds[slotIdx] = inst.id;
        this.data.activeTopTabId = ws.id;
        this.focusedInstanceId = inst.id;
        const count = LAYOUT_SLOT_COUNT[ws.layout];
        this.broadcastTargets = ws.slotInstanceIds
          .slice(0, count)
          .filter((x): x is string => Boolean(x));
        this.syncShellAndViews();
        this.pushState();
        this.schedulePersist();
        if (providerId === 'gemini') {
          this.showToast(
            'Gemini requires Google Sign-In, which Google blocks in embedded Electron views.',
            'warning',
            'Open in Chrome',
            'https://gemini.google.com/app'
          );
        }
        return inst.id;
      }
    }

    const tabId = makeId('tab');
    this.data.topTabs.push({ id: tabId, kind: 'single', instanceId: inst.id });
    this.data.activeTopTabId = tabId;
    this.focusedInstanceId = inst.id;
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();

    if (providerId === 'gemini') {
      this.showToast(
        'Gemini requires Google Sign-In, which Google blocks in embedded Electron views.',
        'warning',
        'Open in Chrome',
        'https://gemini.google.com/app'
      );
    }
    return inst.id;
  }

  private createWebTab(url: string, title?: string): string {
    const clean = (url || '').trim();
    if (!isSafeHttpUrl(clean)) {
      this.showToast('Only http:// and https:// URLs can be opened.', 'warning');
      return '';
    }
    let safeTitle = title || clean;
    try {
      safeTitle = title || new URL(clean).hostname.replace(/^www\./, '');
    } catch {
      // keep raw
    }
    const inst = this.createInstanceRecord('web', {
      url: clean,
      name: safeTitle,
    });
    inst.lastTitle = safeTitle;
    inst.accent = '#9B8776';
    const tabId = makeId('tab');
    this.data.topTabs.push({ id: tabId, kind: 'single', instanceId: inst.id });
    this.data.activeTopTabId = tabId;
    this.focusedInstanceId = inst.id;
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
    return inst.id;
  }

  private activateTopTab(tabId: string): void {
    const tab = this.data.topTabs.find((t) => t.id === tabId);
    if (!tab) return;
    this.stopTween();
    this.data.activeTopTabId = tab.id;
    if (tab.kind === 'single') {
      const inst = this.findInstance(tab.instanceId);
      if (inst?.hibernated) inst.hibernated = false;
      this.focusedInstanceId = tab.instanceId;
      this.broadcastOpen = false;
      this.broadcastTargets = [];
    } else {
      const count = LAYOUT_SLOT_COUNT[tab.layout];
      const activeIds = tab.slotInstanceIds.slice(0, count).filter((x): x is string => Boolean(x));
      for (const id of activeIds) {
        const inst = this.findInstance(id);
        if (inst?.hibernated) inst.hibernated = false;
      }
      if (!activeIds.includes(this.focusedInstanceId || '')) {
        this.focusedInstanceId = activeIds[0] || null;
      }
      this.broadcastTargets = activeIds;
    }
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
  }

  private closeTopTab(tabId: string): void {
    const idx = this.data.topTabs.findIndex((t) => t.id === tabId);
    if (idx === -1) return;
    this.stopTween();
    this.data.topTabs.splice(idx, 1);
    this.cleanupOrphanInstances();

    if (this.data.activeTopTabId === tabId) {
      const next = this.data.topTabs[Math.max(0, idx - 1)] || this.data.topTabs[0];
      if (next) {
        this.activateTopTab(next.id);
        return;
      }
      this.data.activeTopTabId = null;
      this.focusedInstanceId = null;
      this.broadcastOpen = false;
      this.broadcastTargets = [];
    } else {
      const liveIds = new Set(this.data.instances.map((i) => i.id));
      this.broadcastTargets = this.broadcastTargets.filter((id) => liveIds.has(id));
    }
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
  }

  private createWorkspace(opts?: {
    name?: string;
    layout?: LayoutMode;
    slotInstanceIds?: (string | null)[];
    presetId?: string;
  }): string {
    let layout: LayoutMode = opts?.layout || 'dual';
    let name = opts?.name || 'Workspace';
    let ratios: SplitRatios = cloneDefaultRatios();
    let slots: (string | null)[] = [];

    if (opts?.presetId) {
      const preset = this.data.presets.find((p) => p.id === opts.presetId);
      if (preset) {
        layout = preset.layout;
        name = preset.name;
        ratios = structuredClone(preset.ratios);
        const need = LAYOUT_SLOT_COUNT[layout];
        for (let i = 0; i < need; i++) {
          const pid = preset.providerIds[i];
          if (!pid) {
            slots.push(null);
            continue;
          }
          // Reuse existing live instance of this provider when available to save RAM!
          const existing = this.data.instances.find(
            (inst) => inst.providerId === pid && !slots.includes(inst.id)
          );
          if (existing) {
            existing.hibernated = false;
            slots.push(existing.id);
          } else {
            slots.push(this.createInstanceRecord(pid).id);
          }
        }
      }
    } else {
      const need = LAYOUT_SLOT_COUNT[layout];
      if (opts?.slotInstanceIds) {
        slots = opts.slotInstanceIds.slice(0, need);
      } else {
        // Seed with focused instance + other open instances!
        const ordered: string[] = [];
        if (this.focusedInstanceId) ordered.push(this.focusedInstanceId);
        for (const inst of this.data.instances) {
          if (!ordered.includes(inst.id)) ordered.push(inst.id);
        }
        slots = ordered.slice(0, need);
      }
      while (slots.length < need) slots.push(null);
      if (!opts?.name) {
        name = defaultWorkspaceName(layout);
      }
    }

    const ws: WorkspaceTopTab = {
      id: makeId('ws'),
      kind: 'workspace',
      name,
      layout,
      slotInstanceIds: slots,
      ratios,
    };
    this.data.topTabs.push(ws);
    this.data.activeTopTabId = ws.id;
    const activeIds = slots.filter((x): x is string => Boolean(x));
    for (const id of activeIds) {
      const inst = this.findInstance(id);
      if (inst?.hibernated) inst.hibernated = false;
    }
    this.focusedInstanceId = activeIds[0] || null;
    this.broadcastTargets = activeIds;
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
    return ws.id;
  }

  private switchModeQuick(target: 'single' | LayoutMode): void {
    const active = this.getActiveTopTab();
    if (target === 'single') {
      if (active?.kind === 'single') return;
      const id = this.focusedInstanceId || active?.slotInstanceIds.find((x): x is string => Boolean(x));
      if (id) this.promoteInstanceToSingle(id);
      return;
    }

    if (active?.kind === 'workspace') {
      this.setWorkspaceLayout(active.id, target);
      return;
    }

    // Reuse an existing workspace tab if one matches? Better: create or switch to the latest workspace if only 1 exists with same layout
    this.createWorkspace({ layout: target });
  }

  private setWorkspaceLayout(workspaceId: string, layout: LayoutMode): void {
    const ws = this.data.topTabs.find(
      (t): t is WorkspaceTopTab => t.id === workspaceId && t.kind === 'workspace'
    );
    if (!ws) return;
    const need = LAYOUT_SLOT_COUNT[layout];
    ws.layout = layout;
    // Keep auto-generated tab titles in sync when switching Dual <-> Triple <-> Quad!
    if (isDefaultWorkspaceName(ws.name)) {
      ws.name = defaultWorkspaceName(layout);
    }
    const existing = ws.slotInstanceIds.filter((x): x is string => Boolean(x));
    const next: (string | null)[] = existing.slice(0, need);
    // Auto-fill new empty slots from other unslotted open instances when expanding
    if (next.length < need) {
      for (const inst of this.data.instances) {
        if (next.length >= need) break;
        if (!next.includes(inst.id)) next.push(inst.id);
      }
    }
    while (next.length < need) next.push(null);
    ws.slotInstanceIds = next;
    for (const id of next) {
      const inst = this.findInstance(id);
      if (inst?.hibernated) inst.hibernated = false;
    }
    this.broadcastTargets = next.filter((x): x is string => Boolean(x));
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
  }

  private promoteInstanceToSingle(instanceId: string): void {
    const inst = this.findInstance(instanceId);
    if (!inst) return;
    inst.hibernated = false;
    const existingTab = this.data.topTabs.find(
      (t) => t.kind === 'single' && t.instanceId === instanceId
    );
    if (existingTab) {
      this.activateTopTab(existingTab.id);
      return;
    }
    const tabId = makeId('tab');
    this.data.topTabs.push({ id: tabId, kind: 'single', instanceId });
    this.data.activeTopTabId = tabId;
    this.focusedInstanceId = instanceId;
    this.broadcastOpen = false;
    this.syncShellAndViews();
    this.pushState();
    this.schedulePersist();
  }

  private runNavAction(
    instanceId: string,
    action: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'toggleMute'
  ): void {
    const inst = this.findInstance(instanceId);
    if (!inst) return;
    if (inst.hibernated) {
      inst.hibernated = false;
      this.syncShellAndViews();
    }
    const view = this.viewPool.get(instanceId);
    if (!view) return;
    const wc = view.webContents;
    switch (action) {
      case 'back':
        if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
        break;
      case 'forward':
        if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
        break;
      case 'reload':
        wc.reload();
        break;
      case 'stop':
        wc.stop();
        break;
      case 'home': {
        const provider = resolveProvider(inst.providerId, this.data.customSites);
        wc.loadURL(provider?.webUrl || inst.url).catch(() => {});
        break;
      }
      case 'zoomIn': {
        const next = Math.min(2, Math.round(((inst.zoomFactor || 1) + 0.1) * 10) / 10);
        if (next === inst.zoomFactor) return;
        inst.zoomFactor = next;
        wc.setZoomFactor(inst.zoomFactor);
        break;
      }
      case 'zoomOut': {
        const next = Math.max(0.5, Math.round(((inst.zoomFactor || 1) - 0.1) * 10) / 10);
        if (next === inst.zoomFactor) return;
        inst.zoomFactor = next;
        wc.setZoomFactor(inst.zoomFactor);
        break;
      }
      case 'zoomReset':
        if (inst.zoomFactor === 1) return;
        inst.zoomFactor = 1;
        wc.setZoomFactor(1);
        break;
      case 'toggleMute':
        inst.muted = !inst.muted;
        wc.setAudioMuted(inst.muted);
        break;
    }
    this.pushState();
    this.schedulePersist();
  }

  private openOverlay(payload: OverlayPayload): void {
    if (payload.mode === 'none') {
      this.closeOverlay();
      return;
    }
    this.cancelHelperDispose('overlay');
    this.overlay = payload;
    this.syncShellAndViews();
    this.pushState();
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.focus();
    }
  }

  private closeOverlay(): void {
    if (this.overlay.mode === 'snip') {
      this.snip.clear();
    }
    this.overlay = { mode: 'none' };
    this.syncShellAndViews();
    this.scheduleHelperDispose('overlay');
    this.pushState();
  }

  private toggleTabBar(collapsed?: boolean): void {
    const next = collapsed !== undefined ? Boolean(collapsed) : !this.tabBarCollapsed;
    if (next === this.tabBarCollapsed) return;
    this.tabBarCollapsed = next;
    this.pushState();
    this.animateChromeBars(
      this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0,
      this.findBarOpen ? 40 : 0,
      this.tabBarCollapsed ? 0 : CHROME.TAB_BAR_HEIGHT
    );
  }

  private toggleBroadcastBar(open?: boolean): void {
    const active = this.getActiveTopTab();
    if (active?.kind !== 'workspace') {
      this.broadcastOpen = false;
    } else {
      this.broadcastOpen = open !== undefined ? open : !this.broadcastOpen;
      if (this.broadcastOpen) {
        const count = LAYOUT_SLOT_COUNT[active.layout];
        const visible = active.slotInstanceIds
          .slice(0, count)
          .filter((x): x is string => Boolean(x));
        if (this.broadcastTargets.length === 0) {
          this.broadcastTargets = visible;
        } else {
          this.broadcastTargets = this.broadcastTargets.filter((id) => visible.includes(id));
          if (this.broadcastTargets.length === 0) this.broadcastTargets = visible;
        }
      }
    }
    this.pushState();
    this.animateChromeBars(this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0, this.findBarOpen ? 40 : 0);
  }

  private startDividerDrag(dividerId: DividerId, cursor: string): void {
    const active = this.getActiveTopTab();
    if (!active || active.kind !== 'workspace') return;
    if (active.locked) return;
    this.stopTween();
    this.finishDividerDrag();

    this.cancelHelperDispose('overlay');
    this.activeDrag = { workspaceId: active.id, dividerId };
    this.usingPointerDrag = false;
    this.overlay = { mode: 'drag-shield', cursor };
    const overlayView = this.ensureOverlayView();
    const { width: contentW, height: contentH } = this.getSafeContentSize();
    overlayView.setBounds({ x: 0, y: 0, width: contentW, height: contentH });
    this.win.contentView.addChildView(overlayView);
    if (!overlayView.webContents.isDestroyed()) {
      overlayView.webContents.send('state:changed', this.getState());
      overlayView.webContents.focus();
    }

    // On Wayland, screen.getCursorScreenPoint() returns (0,0) and would snap the divider left before pointermove fires;
    // rely on drag-shield's exact window-local pointermove events on Wayland.
    if (!this.isWayland) {
      const pollMs = process.platform === 'linux' ? 33 : 16;
      this.dragTimer = setInterval(() => {
        if (!this.activeDrag || this.win.isDestroyed()) {
          this.finishDividerDrag();
          return;
        }
        if (this.usingPointerDrag) return;
        const pt = screen.getCursorScreenPoint();
        const cb = this.win.getContentBounds();
        this.applyDividerDragAt(pt.x - cb.x, pt.y - cb.y);
      }, pollMs);
    }
  }

  private applyDividerDragAt(localX: number, localY: number): void {
    if (!this.activeDrag || this.win.isDestroyed()) return;
    const ws = this.data.topTabs.find(
      (t): t is WorkspaceTopTab =>
        t.id === this.activeDrag!.workspaceId && t.kind === 'workspace'
    );
    if (!ws) {
      this.finishDividerDrag();
      return;
    }
    const { width: cw, height: ch } = this.getSafeContentSize();
    ws.ratios = updateRatiosForPointer(
      ws.ratios,
      this.activeDrag.dividerId,
      localX,
      localY,
      cw,
      ch,
      this.broadcastOpen,
      this.findBarOpen,
      this.tabBarCollapsed
    );

    const computed = computeWorkspaceLayout(
      cw,
      ch,
      ws.layout,
      ws.ratios,
      this.broadcastOpen,
      this.findBarOpen,
      this.tabBarCollapsed
    );
    const count = LAYOUT_SLOT_COUNT[ws.layout];
    for (let i = 0; i < count; i++) {
      const id = ws.slotInstanceIds[i];
      if (!id) continue;
      if (computed.slots[i]) {
        this.viewPool.setViewBounds(id, computed.slots[i].webRect);
      }
    }

    if (!this.shellView.webContents.isDestroyed()) {
      this.shellView.webContents.send('layout:liveRatios', {
        workspaceId: ws.id,
        ratios: ws.ratios,
      });
    }
  }

  private finishDividerDrag(): void {
    if (this.dragTimer) {
      clearInterval(this.dragTimer);
      this.dragTimer = null;
    }
    this.usingPointerDrag = false;
    if (!this.activeDrag && this.overlay.mode !== 'drag-shield') return;
    this.activeDrag = null;
    this.overlay = { mode: 'none' };
    this.syncShellAndViews();
    this.scheduleHelperDispose('overlay');
    this.pushState();
    this.schedulePersist(200);
  }

  private closeSnipWindow(): void {
    if (this.snipView && !this.snipView.webContents.isDestroyed()) {
      try {
        this.snipView.webContents.close({ waitForBeforeUnload: false });
      } catch {
        // ignore
      }
    }
    this.snipView = null;
    if (this.snipWin && !this.snipWin.isDestroyed()) {
      try {
        this.snipWin.close();
      } catch {
        // ignore
      }
    }
    this.snipWin = null;
  }

  private async startSnip(): Promise<void> {
    const now = Date.now();
    if (this.snipInFlight || (this.snipWin && !this.snipWin.isDestroyed())) return;
    if (now - this.lastSnipTriggerAt < 500) return;
    this.lastSnipTriggerAt = now;
    this.snipInFlight = true;
    try {
      // If our overlay modal is covering the window, close it cleanly first
      if (this.overlay.mode !== 'none') {
        this.closeOverlay();
      }

      // Capture the FULL display under the cursor BEFORE restoring For All (works over background apps!)
      const frame = await this.snip.captureDisplayUnderCursor();
      const b = frame.displayBounds;

      const snipWin = new BaseWindow({
        x: b.x,
        y: b.y,
        width: b.width,
        height: b.height,
        frame: false,
        transparent: false,
        alwaysOnTop: true,
        skipTaskbar: true,
        // Keep resizable/movable enabled so Mutter Wayland & X11 WMs honor true fullscreen instead of clamping to workArea
        resizable: true,
        movable: true,
        minimizable: false,
        maximizable: true,
        fullscreenable: true,
        fullscreen: this.isWayland,
        show: false,
        backgroundColor: '#000000',
      });
      snipWin.setAlwaysOnTop(true, 'screen-saver');

      const snipView = new WebContentsView({
        webPreferences: {
          preload: this.resolvePreloadPath(),
          contextIsolation: true,
          nodeIntegration: false,
          sandbox: true,
        },
      });
      snipWin.contentView.addChildView(snipView);
      const syncSnipBounds = () => {
        if (snipWin.isDestroyed() || snipView.webContents.isDestroyed()) return;
        const cb = snipWin.getContentBounds();
        snipView.setBounds({
          x: 0,
          y: 0,
          width: Math.max(100, Math.round(cb.width)),
          height: Math.max(100, Math.round(cb.height)),
        });
      };
      syncSnipBounds();
      snipWin.on('resize', syncSnipBounds);
      snipWin.on('show', syncSnipBounds);
      snipWin.on('enter-full-screen', syncSnipBounds);
      const snipSettleTimers: NodeJS.Timeout[] = [];

      this.snipWin = snipWin;
      this.snipView = snipView;

      snipWin.on('closed', () => {
        for (const t of snipSettleTimers) clearTimeout(t);
        if (this.snipView && !this.snipView.webContents.isDestroyed()) {
          this.snipView.webContents.close({ waitForBeforeUnload: false });
        }
        this.snipView = null;
        this.snipWin = null;
      });

      const snipHtml = this.resolveRendererHtml('snip.html');
      await snipView.webContents.loadFile(snipHtml);
      if (snipWin.isDestroyed()) return;
      snipView.webContents.send('snip:frame', this.snip.getLastFramePayload());
      snipWin.show();
      if (this.isWayland) {
        if (!snipWin.isFullScreen()) snipWin.setFullScreen(true);
      } else if (process.platform === 'linux') {
        snipWin.setBounds(b);
      }
      syncSnipBounds();
      // Re-sync after compositor fullscreen configure settles on Wayland/X11 so corners never stay clipped or misaligned
      snipSettleTimers.push(setTimeout(syncSnipBounds, 60));
      snipSettleTimers.push(setTimeout(syncSnipBounds, 180));
      snipWin.focus();
      snipView.webContents.focus();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      this.closeSnipWindow();
      if (msg === 'SNIP_CANCELLED') {
        return;
      }
      if (msg === 'SNIP_PORTAL_DENIED') {
        const hint =
          'Ubuntu Wayland denied the screenshot request. Click Allow when prompted (focus For All first if called from a hotkey).';
        if (this.win.isVisible() && this.win.isFocused()) {
          this.showToast(hint, 'warning');
        } else {
          this.showOsNotification('For All Screenshot', hint);
        }
        return;
      }
      this.showToast(
        this.isCrostini
          ? 'Crostini sandboxes Linux screen capture. Use ChromeOS Ctrl+Shift+Show Windows, then press Ctrl+V in any AI pane.'
          : 'Screen capture failed or timed out on this display.',
        'warning'
      );
    } finally {
      this.snipInFlight = false;
    }
  }

  private recordRecentPrompt(text: string): void {
    const clean = text.trim().slice(0, 2000);
    if (!clean) return;
    this.data.recentPrompts = [
      clean,
      ...this.data.recentPrompts.filter((p) => p !== clean),
    ].slice(0, 15);
    this.schedulePersist();
  }

  private registerIpc(): void {
    ipcMain.handle('state:get', () => this.getState(this.overlay.mode === 'history'));
    ipcMain.handle('window:getContentSize', () => this.getSafeContentSize());
    ipcMain.handle('window:minimize', () => this.win.minimize());
    ipcMain.handle('window:toggleMaximize', () => {
      const display = screen.getDisplayMatching(this.win.getBounds());
      const wa = display.workArea;
      const cur = this.win.getBounds();
      // Wayland display.workArea ignores GNOME dock/top-bar, so trust native isMaximized() on Wayland.
      const looksFull = !this.isWayland && cur.width >= wa.width - 20 && cur.height >= wa.height - 20;

      if (this.win.isMaximized() || (!this.isWayland && (this.manualMaximized || looksFull))) {
        this.manualMaximized = false;
        this.isMaximized = false;
        if (this.win.isMaximized()) {
          this.win.unmaximize();
        } else if (this.preMaximizeBounds) {
          this.win.setBounds(this.preMaximizeBounds);
        } else {
          this.win.setSize(CHROME.DEFAULT_WINDOW_W, CHROME.DEFAULT_WINDOW_H);
          this.win.center();
        }
        this.scheduleBoundsSync(true);
        this.pushState();
      } else {
        this.preMaximizeBounds = { ...cur };
        this.manualMaximized = !this.isWayland;
        this.isMaximized = true;
        this.win.maximize();
        // Crostini/Sommelier fallback: if maximize() failed to expand window, force workArea bounds!
        if (!this.isWayland) {
          setTimeout(() => {
            if (this.win.isDestroyed() || !this.manualMaximized) return;
            const after = this.win.getBounds();
            if (after.width < wa.width - 24 || after.height < wa.height - 24) {
              this.win.setBounds(wa);
            }
            this.syncShellAndViews();
            this.sendContentSize();
            this.pushState();
          }, 160);
        }
        if (process.platform === 'linux') {
          setTimeout(() => {
            if (this.win.isDestroyed()) return;
            this.isMaximized = this.win.isMaximized();
            this.syncShellAndViews();
            this.sendContentSize();
            this.pushState();
          }, 420);
        }
      }
    });
    ipcMain.handle('window:close', () => this.win.close());

    ipcMain.handle('tab:activate', (_e, tabId: string) => this.activateTopTab(tabId));
    ipcMain.handle('tab:close', (_e, tabId: string) => this.closeTopTab(tabId));
    ipcMain.handle('tab:reorder', (_e, from: number, to: number) => {
      if (from === to || from < 0 || to < 0 || from >= this.data.topTabs.length || to >= this.data.topTabs.length) {
        return;
      }
      const [moved] = this.data.topTabs.splice(from, 1);
      this.data.topTabs.splice(to, 0, moved);
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('tab:createAi', (_e, providerId: string, opts) =>
      this.createAiTab(providerId, opts)
    );
    ipcMain.handle('tab:createWeb', (_e, url: string, title?: string) =>
      this.createWebTab(url, title)
    );

    ipcMain.handle('workspace:create', (_e, opts) => this.createWorkspace(opts));
    ipcMain.handle('mode:switchQuick', (_e, target: 'single' | LayoutMode) =>
      this.switchModeQuick(target)
    );
    ipcMain.handle('workspace:setLayout', (_e, wsId: string, layout: LayoutMode) =>
      this.setWorkspaceLayout(wsId, layout)
    );
    ipcMain.handle('workspace:rename', (_e, wsId: string, name: string) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      ws.name = name.trim().slice(0, 40) || ws.name;
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('workspace:assignSlot', (_e, wsId: string, slotIndex: number, instanceId: string | null) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      const count = LAYOUT_SLOT_COUNT[ws.layout];
      if (!Number.isInteger(slotIndex) || slotIndex < 0 || slotIndex >= count) return;
      if (instanceId) {
        const existingAt = ws.slotInstanceIds.slice(0, count).indexOf(instanceId);
        if (existingAt >= 0 && existingAt !== slotIndex) {
          ws.slotInstanceIds[existingAt] = ws.slotInstanceIds[slotIndex] ?? null;
        }
      }
      ws.slotInstanceIds[slotIndex] = instanceId;
      if (instanceId) {
        const inst = this.findInstance(instanceId);
        if (inst?.hibernated) inst.hibernated = false;
        this.focusedInstanceId = instanceId;
      }
      this.broadcastTargets = ws.slotInstanceIds
        .slice(0, count)
        .filter((x): x is string => Boolean(x));
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('workspace:swapSlots', (_e, wsId: string, a: number, b: number) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      const count = LAYOUT_SLOT_COUNT[ws.layout];
      if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b < 0 || a >= count || b >= count) {
        return;
      }
      const tmp = ws.slotInstanceIds[a] ?? null;
      ws.slotInstanceIds[a] = ws.slotInstanceIds[b] ?? null;
      ws.slotInstanceIds[b] = tmp;
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('workspace:promoteSingle', (_e, instanceId: string) =>
      this.promoteInstanceToSingle(instanceId)
    );

    ipcMain.handle('preset:save', (_e, wsId: string, name: string) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      const preset: SavedWorkspacePreset = {
        id: makeId('preset'),
        name: name.trim().slice(0, 40) || ws.name,
        layout: ws.layout,
        providerIds: ws.slotInstanceIds.map((id) => this.findInstance(id)?.providerId || null),
        ratios: structuredClone(ws.ratios),
      };
      this.data.presets.push(preset);
      this.showToast(`Saved preset "${preset.name}"`, 'success');
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('preset:rename', (_e, presetId: string, name: string) => {
      const preset = this.data.presets.find((p) => p.id === presetId);
      if (!preset) return;
      preset.name = name.trim().slice(0, 40) || preset.name;
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('preset:delete', (_e, presetId: string) => {
      this.data.presets = this.data.presets.filter((p) => p.id !== presetId);
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('workspace:toggleLock', (_e, wsId: string) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      ws.locked = !ws.locked;
      this.showToast(
        ws.locked ? `Locked "${ws.name}" layout.` : `Unlocked "${ws.name}" layout.`,
        'info'
      );
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('config:export', async () => {
      const res = await dialog.showSaveDialog(this.win, {
        title: 'Export Workspaces & Prompts',
        defaultPath: 'for-all-workspaces.json',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false };
      const payload = {
        version: 1,
        presets: this.data.presets,
        customSites: this.data.customSites,
        customPrompts: this.data.customPrompts,
        settings: this.data.settings,
      };
      try {
        fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
        this.showToast('Exported workspaces & prompts (no cookies/passwords included).', 'success');
        return { ok: true, path: res.filePath };
      } catch (err) {
        this.showToast('Could not export file (permission or disk error).', 'warning');
        return { ok: false };
      }
    });

    ipcMain.handle('config:import', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Import Workspaces & Prompts',
        filters: [{ name: 'JSON', extensions: ['json'] }],
        properties: ['openFile'],
      });
      if (res.canceled || !res.filePaths[0]) return { ok: false };
      try {
        const parsed = JSON.parse(fs.readFileSync(res.filePaths[0], 'utf-8'));
        if (Array.isArray(parsed.presets)) this.data.presets = parsed.presets;
        if (Array.isArray(parsed.customSites)) {
          this.data.customSites = parsed.customSites.filter((s: CustomSite) =>
            isSafeHttpUrl(String(s?.url || ''))
          );
        }
        if (Array.isArray(parsed.customPrompts)) this.data.customPrompts = parsed.customPrompts;
        if (parsed.settings && typeof parsed.settings === 'object') {
          this.data.settings = {
            ...this.data.settings,
            ...parsed.settings,
            hotkeys: {
              ...this.data.settings.hotkeys,
              ...(parsed.settings.hotkeys || {}),
            },
          };
          this.applyThemeBackground();
          this.syncGlobalHotkeys();
          this.restartMemoryGuard();
        }
        this.pushState();
        this.schedulePersist();
        this.showToast('Imported workspaces & prompts.', 'success');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    });

    ipcMain.handle('instance:close', (_e, instanceId: string) => {
      this.stopTween();
      for (const tab of [...this.data.topTabs]) {
        if (tab.kind === 'single' && tab.instanceId === instanceId) {
          this.data.topTabs = this.data.topTabs.filter((t) => t.id !== tab.id);
        } else if (tab.kind === 'workspace') {
          tab.slotInstanceIds = tab.slotInstanceIds.map((id) => (id === instanceId ? null : id));
        }
      }
      this.viewPool.disposeView(instanceId);
      this.data.instances = this.data.instances.filter((i) => i.id !== instanceId);
      this.broadcastTargets = this.broadcastTargets.filter((id) => id !== instanceId);
      if (!this.data.topTabs.some((t) => t.id === this.data.activeTopTabId)) {
        const next = this.data.topTabs[0];
        if (next) {
          this.activateTopTab(next.id);
          return;
        }
        this.data.activeTopTabId = null;
        this.focusedInstanceId = null;
        this.broadcastOpen = false;
      } else {
        this.focusedInstanceId = this.getDefaultFocusedInstance();
      }
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('instance:hibernate', (_e, instanceId: string) => {
      const inst = this.findInstance(instanceId);
      if (!inst) return;
      this.viewPool.disposeView(instanceId);
      inst.hibernated = true;
      inst.isLoading = false;
      inst.audioPlaying = false;
      inst.memoryMb = undefined;
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('instance:hibernateHidden', () => {
      const visible = this.getVisibleInstanceIds();
      let count = 0;
      for (const inst of this.data.instances) {
        if (!visible.has(inst.id) && !inst.hibernated) {
          this.viewPool.disposeView(inst.id);
          inst.hibernated = true;
          inst.isLoading = false;
          inst.audioPlaying = false;
          inst.memoryMb = undefined;
          count++;
        }
      }
      this.showToast(
        count > 0 ? `Hibernated ${count} background tab${count === 1 ? '' : 's'} to free RAM.` : 'No active background tabs to hibernate.',
        'info'
      );
      this.pushState();
      this.schedulePersist();
      return count;
    });

    ipcMain.handle('instance:wake', (_e, instanceId: string) => {
      const inst = this.findInstance(instanceId);
      if (!inst) return;
      inst.hibernated = false;
      inst.lastActiveAt = Date.now();
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('instance:duplicate', (_e, instanceId: string, separateAccount?: boolean) => {
      const source = this.findInstance(instanceId);
      if (!source) return null;
      const copy = this.createInstanceRecord(source.providerId, {
        name: source.name,
        url: source.url,
        accountLabel: separateAccount ? `Account ${Date.now().toString().slice(-3)}` : undefined,
        separateAccount,
      });
      const tabId = makeId('tab');
      this.data.topTabs.push({ id: tabId, kind: 'single', instanceId: copy.id });
      this.data.activeTopTabId = tabId;
      this.focusedInstanceId = copy.id;
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
      return copy.id;
    });

    ipcMain.handle('instance:focus', (_e, instanceId: string) => {
      this.focusedInstanceId = instanceId;
      const v = this.viewPool.get(instanceId);
      if (v) v.webContents.focus();
      this.pushState();
    });

    ipcMain.handle('nav:action', (_e, instanceId: string, action) =>
      this.runNavAction(instanceId, action)
    );
    ipcMain.handle('nav:go', (_e, instanceId: string, rawUrl: string) => {
      const inst = this.findInstance(instanceId);
      if (!inst) return;
      let target = rawUrl.trim();
      if (!target) return;
      if (!/^https?:\/\//i.test(target)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(target) && !/^localhost:\d+/i.test(target)) {
          this.showToast('Only http:// and https:// URLs are allowed.', 'warning');
          return;
        }
        target = target.includes('.') || /^localhost(:\d+)?(\/|$)/i.test(target)
          ? `https://${target}`
          : `https://duckduckgo.com/?q=${encodeURIComponent(target)}`;
      }
      if (!isSafeHttpUrl(target)) {
        this.showToast('Invalid URL.', 'warning');
        return;
      }
      inst.hibernated = false;
      inst.url = target;
      const v = this.viewPool.ensureView(inst);
      v.webContents.loadURL(target).catch(() => {});
      this.syncShellAndViews();
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('nav:find', (_e, instanceId: string, text: string, forward = true) => {
      const v = this.viewPool.get(instanceId);
      if (!v || !text) return;
      v.webContents.findInPage(text, { forward, findNext: true });
    });
    ipcMain.handle('nav:stopFind', (_e, instanceId: string) => {
      const v = this.viewPool.get(instanceId);
      if (v) v.webContents.stopFindInPage('clearSelection');
    });
    ipcMain.handle('nav:toggleFindBar', (_e, open?: boolean) => {
      this.findBarOpen = open !== undefined ? open : !this.findBarOpen;
      this.pushState();
      this.animateChromeBars(this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT : 0, this.findBarOpen ? 40 : 0);
    });
    ipcMain.handle('tabBar:toggle', (_e, collapsed?: boolean) => this.toggleTabBar(collapsed));

    ipcMain.handle('external:chrome', (_e, url: string) => {
      const launched = openUrlInChromeApp(url);
      this.showToast(
        launched ? 'Opened in an external Chrome app window.' : 'Opened in your default browser.',
        'info'
      );
    });
    ipcMain.handle('external:system', (_e, url: string) => {
      if (isSafeHttpUrl(url)) {
        shell.openExternal(url.trim()).catch(() => {});
      }
    });
    ipcMain.handle('instance:dismissGoogleNotice', (_e, instanceId: string) => {
      const inst = this.findInstance(instanceId);
      if (inst) {
        inst.googleLoginBlocked = false;
        this.pushState();
      }
    });
    ipcMain.handle('toast:dismiss', () => {
      if (this.toastTimer) clearTimeout(this.toastTimer);
      this.toast = null;
      this.syncShellAndViews();
      this.scheduleHelperDispose('toast');
      this.pushState();
    });

    ipcMain.on('layout:dragStart', (_e, dividerId: DividerId, cursor: string) =>
      this.startDividerDrag(dividerId, cursor)
    );
    ipcMain.on('layout:dragMove', (_e, localX: number, localY: number) => {
      if (!this.activeDrag) return;
      if (typeof localX === 'number' && typeof localY === 'number' && Number.isFinite(localX) && Number.isFinite(localY)) {
        this.usingPointerDrag = true;
        this.applyDividerDragAt(localX, localY);
      }
    });
    ipcMain.on('layout:dragEnd', () => this.finishDividerDrag());
    ipcMain.handle('layout:resetDivider', (_e, wsId: string, dividerId: DividerId) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws || ws.locked) return;
      this.animateResetDivider(ws, dividerId);
    });

    ipcMain.handle('overlay:open', (_e, payload: OverlayPayload) => this.openOverlay(payload));
    ipcMain.handle('overlay:close', () => this.closeOverlay());

    ipcMain.handle('broadcast:toggle', (_e, open?: boolean) => this.toggleBroadcastBar(open));
    ipcMain.handle('broadcast:targets', (_e, ids: string[]) => {
      this.broadcastTargets = ids;
      this.pushState();
    });
    ipcMain.handle('prompt:copy', (_e, text: string) => {
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      this.showToast('Prompt copied to clipboard.', 'success');
    });
    ipcMain.handle('prompt:pasteActive', (_e, text: string) => {
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      this.closeOverlay();
      if (this.focusedInstanceId) {
        const v = this.viewPool.get(this.focusedInstanceId);
        if (v) {
          v.webContents.focus();
          setTimeout(() => {
            if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) v.webContents.paste();
          }, 40);
          return;
        }
      }
      this.showToast('Prompt copied — click a message box and press Ctrl+V.', 'info');
    });
    ipcMain.handle('prompt:broadcastPaste', async (_e, text: string, targetIds: string[]) => {
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      const visible = this.getVisibleInstanceIds();
      const eligible = targetIds.filter((id) => {
        if (!visible.has(id)) return false;
        const inst = this.findInstance(id);
        return Boolean(inst && !inst.hibernated);
      });
      let pastedCount = 0;
      for (const id of eligible) {
        if (this.win.isDestroyed()) break;
        const v = this.viewPool.get(id);
        if (!v || v.webContents.isDestroyed()) continue;
        v.webContents.focus();
        await new Promise((r) => setTimeout(r, 70));
        if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
          v.webContents.paste();
          pastedCount++;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      if (pastedCount === 0) {
        this.showToast('Copied prompt! Select at least one active pane to broadcast.', 'warning');
      } else {
        this.showToast(
          `Copied & pasted into ${pastedCount} pane${pastedCount === 1 ? '' : 's'} (click Send in each AI).`,
          'success'
        );
      }
      return { pastedCount };
    });
    ipcMain.on('hotkeys:recording', (_e, active: boolean) => {
      this.hotkeyRecording = Boolean(active);
      // Temporarily unregister OS global shortcut so user can press it while rebinding!
      this.syncGlobalHotkeys();
      this.pushState();
    });
    ipcMain.handle('optimizer:sendToAi', async (_e, metaPrompt: string, providerId: string) => {
      clipboard.writeText(metaPrompt);
      this.recordRecentPrompt(metaPrompt);
      this.closeOverlay();

      if (providerId === 'gemini') {
        this.showToast(
          'Optimizer prompt copied! Gemini requires Chrome for Google Sign-In — press Ctrl+V once open.',
          'warning',
          'Open in Chrome',
          'https://gemini.google.com/app'
        );
        return;
      }

      let target = this.data.instances.find((i) => i.providerId === providerId);
      let needsLoad = false;
      if (!target) {
        const createdId = this.createAiTab(providerId);
        target = this.findInstance(createdId);
        needsLoad = true;
      } else {
        if (target.hibernated) needsLoad = true;
        target.hibernated = false;
        // Focus inside current workspace if already visible there, else activate its single tab
        const visible = this.getVisibleInstanceIds();
        if (!visible.has(target.id)) {
          this.promoteInstanceToSingle(target.id);
        } else {
          this.focusedInstanceId = target.id;
          this.syncShellAndViews();
          this.pushState();
        }
      }

      if (target) {
        if (needsLoad) {
          this.showToast(
            `Opened ${target.name} & copied prompt — press Ctrl+V once the page finishes loading.`,
            'info'
          );
          return;
        }
        const v = this.viewPool.ensureView(target);
        setTimeout(() => {
          if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
            v.webContents.focus();
            v.webContents.paste();
          }
        }, 120);
        this.showToast(
          `Optimizer prompt copied & pasted into ${target.name} — click its input & press Ctrl+V if needed, then send.`,
          'success'
        );
      }
    });
    ipcMain.handle('prompt:save', (_e, prompt: Omit<PromptItem, 'id' | 'builtin'> & { id?: string }) => {
      if (prompt.id) {
        const idx = this.data.customPrompts.findIndex((p) => p.id === prompt.id);
        if (idx >= 0) {
          this.data.customPrompts[idx] = { ...prompt, id: prompt.id, builtin: false };
        }
      } else {
        this.data.customPrompts.unshift({
          ...prompt,
          id: makeId('prompt'),
          builtin: false,
        });
      }
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('prompt:delete', (_e, promptId: string) => {
      this.data.customPrompts = this.data.customPrompts.filter((p) => p.id !== promptId);
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('snip:start', () => this.startSnip());
    ipcMain.handle('snip:getFrame', () => this.snip.getLastFramePayload());
    ipcMain.handle('snip:cancel', () => {
      this.snip.clear();
      this.closeSnipWindow();
    });
    ipcMain.handle('snip:commit', async (_e, crop: Rect, action: 'copy' | 'paste' | 'save', annotatedDataUrl?: string) => {
      if (action === 'save') {
        if (this.snipWin && !this.snipWin.isDestroyed()) {
          if (this.snipWin.isFullScreen()) this.snipWin.setFullScreen(false);
          this.snipWin.hide();
        }
        const saved = await this.snip.saveCropToFile(this.win, crop, annotatedDataUrl);
        if (saved.ok) {
          const img = this.snip.copyCropToClipboard(crop, annotatedDataUrl);
          if (img) this.saveSnipToHistory(img);
        }
        this.snip.clear();
        this.closeSnipWindow();
        if (saved.ok) {
          if (this.win.isFocused()) {
            this.showToast('Screenshot saved & added to History.', 'success');
          } else {
            this.showOsNotification('For All', 'Screenshot saved & added to History.');
          }
        }
        return saved;
      }

      const img = this.snip.copyCropToClipboard(crop, annotatedDataUrl);
      if (img) this.saveSnipToHistory(img);
      this.snip.clear();
      this.closeSnipWindow();
      if (!img) {
        this.showToast('Could not crop screenshot.', 'warning');
        return { ok: false };
      }

      if (action === 'paste') {
        this.showAndFocusMainWindow();
        if (this.focusedInstanceId) {
          const v = this.viewPool.get(this.focusedInstanceId);
          if (v) {
            setTimeout(() => {
              if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
                v.webContents.focus();
                v.webContents.paste();
              }
            }, process.platform === 'linux' ? 180 : 90);
            this.showToast('Screenshot pasted into active pane & saved to History.', 'success');
            return { ok: true };
          }
        }
        this.showToast('Screenshot copied (press Ctrl+V in any AI).', 'success');
        return { ok: true };
      }

      if (this.win.isVisible() && this.win.isFocused()) {
        this.showToast('Screenshot copied & saved to History.', 'success');
      } else {
        this.showOsNotification(
          'For All Screenshot',
          'Copied to clipboard! Press Ctrl+V in any AI or app.'
        );
      }
      return { ok: true };
    });

    // Clip & Snip History
    ipcMain.handle('history:pasteSnip', (_e, id: string, pasteNow = true) => {
      const item = this.data.snipHistory.find((s) => s.id === id);
      if (!item || !fs.existsSync(item.filePath)) {
        this.data.snipHistory = this.data.snipHistory.filter((s) => s.id !== id);
        this.pushState();
        this.schedulePersist();
        this.showToast('Saved screenshot file was removed.', 'warning');
        return;
      }
      const img = nativeImage.createFromPath(item.filePath);
      if (img.isEmpty()) return;
      clipboard.writeImage(img);
      if (!pasteNow) {
        this.showToast('Screenshot copied to clipboard.', 'success');
        return;
      }
      this.closeOverlay();
      if (this.focusedInstanceId) {
        const v = this.viewPool.get(this.focusedInstanceId);
        if (v) {
          setTimeout(() => {
            if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
              v.webContents.focus();
              v.webContents.paste();
            }
          }, 70);
          this.showToast('Screenshot pasted from History.', 'success');
          return;
        }
      }
      this.showToast('Screenshot copied from History.', 'info');
    });
    ipcMain.handle('history:saveSnip', async (_e, id: string) => {
      const item = this.data.snipHistory.find((s) => s.id === id);
      if (!item || !fs.existsSync(item.filePath)) return { ok: false };
      const res = await dialog.showSaveDialog(this.win, {
        title: 'Save Screenshot',
        defaultPath: `for-all-${id}.png`,
        filters: [{ name: 'PNG Image', extensions: ['png'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false };
      try {
        fs.copyFileSync(item.filePath, res.filePath);
        this.showToast('Screenshot exported.', 'success');
        return { ok: true, path: res.filePath };
      } catch {
        this.showToast('Could not save screenshot (permission or disk error).', 'warning');
        return { ok: false };
      }
    });
    ipcMain.handle('history:deleteSnip', (_e, id: string) => {
      const item = this.data.snipHistory.find((s) => s.id === id);
      if (item?.filePath && fs.existsSync(item.filePath)) {
        try { fs.unlinkSync(item.filePath); } catch { /* ignore */ }
      }
      this.data.snipHistory = this.data.snipHistory.filter((s) => s.id !== id);
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('history:clearSnips', () => {
      for (const item of this.data.snipHistory) {
        if (item.filePath && fs.existsSync(item.filePath)) {
          try { fs.unlinkSync(item.filePath); } catch { /* ignore */ }
        }
      }
      this.data.snipHistory = [];
      this.pushState();
      this.schedulePersist();
    });

    // Cross-AI Scratchpad / Answer Collector
    ipcMain.handle('scratchpad:add', (_e, card: Omit<ScratchpadCard, 'id' | 'createdAt'>) => {
      this.data.scratchpadCards.unshift({
        ...card,
        id: makeId('card'),
        createdAt: Date.now(),
      });
      this.data.scratchpadCards = this.data.scratchpadCards.slice(0, 40);
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('scratchpad:captureClipboard', () => {
      const text = clipboard.readText().trim();
      if (!text) {
        this.showToast('Clipboard has no text to capture.', 'warning');
        return false;
      }
      const inst = this.findInstance(this.focusedInstanceId);
      const sourceAi = inst?.name || 'Note';
      this.data.scratchpadCards.unshift({
        id: makeId('card'),
        title: `${sourceAi} · ${text.slice(0, 38).replace(/\s+/g, ' ')}`,
        sourceAi,
        accent: inst?.accent || '#f3ad90',
        content: text,
        createdAt: Date.now(),
      });
      this.data.scratchpadCards = this.data.scratchpadCards.slice(0, 40);
      this.showToast(`Pinned clipboard snippet from ${sourceAi}.`, 'success');
      this.pushState();
      this.schedulePersist();
      return true;
    });
    ipcMain.handle('scratchpad:delete', (_e, id: string) => {
      this.data.scratchpadCards = this.data.scratchpadCards.filter((c) => c.id !== id);
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('scratchpad:notes', (_e, text: string) => {
      this.data.scratchpadNotes = text;
      this.schedulePersist(400);
    });
    ipcMain.handle('scratchpad:synthesize', (_e, providerId: string, cardIds?: string[]) => {
      const cards = cardIds?.length
        ? this.data.scratchpadCards.filter((c) => cardIds.includes(c.id))
        : this.data.scratchpadCards;
      if (cards.length === 0) {
        this.showToast('Pin at least one answer snippet first.', 'warning');
        return;
      }
      const compiled = [
        'Compare, verify, and synthesize the excerpts below into ONE concise, accurate final answer. Call out any contradictions.',
        '',
        ...cards.map((c, idx) => `--- Excerpt ${idx + 1} (${c.sourceAi}) ---\n${c.content}`),
      ].join('\n');
      clipboard.writeText(compiled);
      this.recordRecentPrompt(compiled);
      this.closeOverlay();

      if (providerId === 'gemini') {
        this.showToast(
          `Synthesis prompt copied (${cards.length} excerpts)! Open Gemini in Chrome and press Ctrl+V.`,
          'warning',
          'Open in Chrome',
          'https://gemini.google.com/app'
        );
        return;
      }

      let target = this.data.instances.find((i) => i.providerId === providerId);
      let needsLoad = false;
      if (!target) {
        target = this.findInstance(this.createAiTab(providerId));
        needsLoad = true;
      } else {
        if (target.hibernated) needsLoad = true;
        target.hibernated = false;
        if (!this.getVisibleInstanceIds().has(target.id)) {
          this.promoteInstanceToSingle(target.id);
        }
      }
      if (target) {
        this.focusedInstanceId = target.id;
        if (needsLoad) {
          this.pushState();
          this.showToast(
            `Opened ${target.name} & copied synthesis (${cards.length} excerpts) — press Ctrl+V once loaded.`,
            'info'
          );
          return;
        }
        const v = this.viewPool.ensureView(target);
        setTimeout(() => {
          if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
            v.webContents.focus();
            v.webContents.paste();
          }
        }, 120);
        this.pushState();
        this.showToast(`Synthesis prompt pasted into ${target.name} (${cards.length} excerpts).`, 'success');
      }
    });

    ipcMain.handle('memory:optimizeNow', () => this.optimizeMemoryNow());

    ipcMain.handle('site:save', (_e, site: Omit<CustomSite, 'id' | 'category'> & { id?: string }) => {
      let cleanUrl = site.url.trim();
      if (!cleanUrl) return;
      if (!/^https?:\/\//i.test(cleanUrl)) {
        if (/^[a-z][a-z0-9+.-]*:/i.test(cleanUrl)) {
          this.showToast('Custom site must use http:// or https://.', 'warning');
          return;
        }
        cleanUrl = `https://${cleanUrl}`;
      }
      if (!isSafeHttpUrl(cleanUrl)) {
        this.showToast('Invalid custom website URL.', 'warning');
        return;
      }
      if (site.id) {
        const idx = this.data.customSites.findIndex((s) => s.id === site.id);
        if (idx >= 0) {
          this.data.customSites[idx] = { ...site, id: site.id, url: cleanUrl, category: 'Custom' };
        }
      } else {
        this.data.customSites.push({
          ...site,
          id: makeId('site'),
          url: cleanUrl,
          category: 'Custom',
        });
      }
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('site:delete', (_e, siteId: string) => {
      this.data.customSites = this.data.customSites.filter((s) => s.id !== siteId);
      this.pushState();
      this.schedulePersist();
    });

    ipcMain.handle('settings:update', (_e, patch: Partial<AppSettings>) => {
      const next: AppSettings = {
        ...this.data.settings,
        ...patch,
        hotkeys: patch.hotkeys
          ? { ...this.data.settings.hotkeys, ...patch.hotkeys }
          : this.data.settings.hotkeys,
      };
      // Low-end PC optimization mode automatically disables animations & trims idle memory
      const turningLowEndOn = patch.lowEndMode === true && !this.data.settings.lowEndMode;
      if (typeof next.hibernateAfterMinutes !== 'number' || !Number.isFinite(next.hibernateAfterMinutes) || next.hibernateAfterMinutes < 0) {
        next.hibernateAfterMinutes = 30;
      }
      if (turningLowEndOn) {
        next.animations = false;
        if (!next.hibernateAfterMinutes || next.hibernateAfterMinutes > 5) {
          next.hibernateAfterMinutes = 5;
        }
      }
      this.data.settings = next;
      if (patch.theme || patch.themeAppearance) {
        this.applyThemeBackground();
      }
      if (patch.lowEndMode !== undefined) {
        this.restartMemoryGuard();
      }
      if (patch.globalSnipHotkey !== undefined || patch.hotkeys !== undefined) {
        this.syncGlobalHotkeys();
      }
      this.pushState();
      this.schedulePersist();
      if (turningLowEndOn) {
        // Trigger immediate real RAM savings right when toggled ON!
        this.optimizeMemoryNow();
      }
    });

    ipcMain.handle('instance:clearPartition', async (_e, instanceId: string) => {
      const inst = this.findInstance(instanceId);
      if (!inst) return;
      await this.sessions.clearPartition(inst.partition);
      const v = this.viewPool.get(instanceId);
      if (v) v.webContents.reload();
      this.showToast(`Cleared session & cookies for ${inst.name}.`, 'info');
    });

    ipcMain.handle('app:relaunch', () => {
      this.store.saveNow(this.data);
      app.relaunch();
      app.exit(0);
    });

    // Local coding agents (Antigravity IDE, agy --hub web UI, Codex CLI)
    ipcMain.handle('tools:status', () => this.localTools.getStatus());

    ipcMain.handle('tools:launchAntigravityIde', async (_e, chooseFolder?: boolean) => {
      let folderPath: string | undefined;
      if (chooseFolder) {
        const res = await dialog.showOpenDialog(this.win, {
          title: 'Open Folder in Antigravity IDE',
          properties: ['openDirectory'],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        folderPath = res.filePaths[0];
      }
      const out = this.localTools.launchAntigravityIde(folderPath);
      if (out.ok) {
        this.showToast(
          folderPath ? `Opening "${path.basename(folderPath)}" in Antigravity IDE...` : 'Launching Antigravity IDE...',
          'success'
        );
      } else {
        this.showToast(out.error || 'Could not launch Antigravity IDE.', 'warning');
      }
      return out;
    });

    ipcMain.handle(
      'tools:startAntigravityHub',
      async (_e, opts?: { chooseFolder?: boolean; openTab?: boolean }) => {
        let folderPath: string | undefined;
        if (opts?.chooseFolder) {
          const res = await dialog.showOpenDialog(this.win, {
            title: 'Select Workspace Folder for Antigravity Hub (agy --hub)',
            properties: ['openDirectory'],
          });
          if (res.canceled || !res.filePaths[0]) return { ok: false };
          folderPath = res.filePaths[0];
        }
        const out = await this.localTools.startAntigravityHub(folderPath);
        if (out.ok && out.url) {
          if (opts?.openTab !== false) {
            const existing = this.data.instances.find((i) => i.providerId === 'antigravity');
            if (existing) {
              existing.hibernated = false;
              existing.url = out.url;
              const existingTab = this.data.topTabs.find(
                (t) => t.kind === 'single' && t.instanceId === existing.id
              );
              if (existingTab) {
                this.activateTopTab(existingTab.id);
              } else {
                this.promoteInstanceToSingle(existing.id);
              }
              const view = this.viewPool.get(existing.id);
              if (view && view.webContents.getURL() !== out.url) {
                view.webContents.loadURL(out.url).catch(() => {});
              }
            } else {
              this.createAiTab('antigravity', { url: out.url, name: 'Antigravity' });
            }
          }
          this.showToast(`Connected to Antigravity Hub (${ANTIGRAVITY_HUB_URL}).`, 'success');
        } else if (out.error) {
          this.showToast(out.error, 'warning');
        }
        return out;
      }
    );

    ipcMain.handle('tools:stopAntigravityHub', () => {
      this.localTools.stopAntigravityHub();
      this.showToast('Stopped Antigravity Hub server.', 'info');
    });

    ipcMain.handle('tools:launchCodexCli', async (_e, chooseFolder?: boolean) => {
      let folderPath: string | undefined;
      if (chooseFolder) {
        const res = await dialog.showOpenDialog(this.win, {
          title: 'Select Project Folder for Codex CLI',
          properties: ['openDirectory'],
        });
        if (res.canceled || !res.filePaths[0]) return { ok: false };
        folderPath = res.filePaths[0];
      }
      const out = this.localTools.launchCodexCli(folderPath);
      if (out.ok) {
        this.showToast(
          folderPath ? `Opened Codex CLI in "${path.basename(folderPath)}".` : 'Opened Codex CLI in terminal.',
          'success'
        );
      } else {
        this.showToast(out.error || 'Could not open Codex CLI.', 'warning');
      }
      return out;
    });
  }
}
