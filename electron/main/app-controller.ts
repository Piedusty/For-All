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
import { MemoryGuard } from './memory-guard';
import { PersistedData, PersistenceStore } from './persistence-store';
import { openUrlInChromeApp, SessionRegistry } from './session-registry';
import { SnipService } from './snip-service';
import { ViewPool } from './view-pool';

function makeId(prefix: string): string {
  return `${prefix}-${crypto.randomBytes(4).toString('hex')}`;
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
  private memoryGuard = new MemoryGuard();

  private data: PersistedData;
  private lowEndActiveAtBoot: boolean;
  private globalSnipRegistered = false;
  private focusedInstanceId: string | null = null;
  private broadcastOpen = false;
  private broadcastTargets: string[] = [];
  private findBarOpen = false;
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
  private hibernateCheckTimer: NodeJS.Timeout | null = null;
  private animatedBottomReserve = 0;
  private animatedFindOffset = 0;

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

    const stripBg = this.getStripBgColor();
    this.win = new BaseWindow({
      width: Math.max(CHROME.MIN_WINDOW_W, winW),
      height: Math.max(CHROME.MIN_WINDOW_H, winH),
      x: saved?.x,
      y: saved?.y,
      minWidth: CHROME.MIN_WINDOW_W,
      minHeight: CHROME.MIN_WINDOW_H,
      frame: false,
      title: 'For All',
      backgroundColor: stripBg,
      icon: iconPath,
    });

    if (saved?.maximized) {
      this.win.maximize();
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

    this.shellView.webContents.on('before-input-event', (event, input) => {
      this.handleShortcut(input, event);
    });

    // Pool for independent AI WebContentsViews
    this.viewPool = new ViewPool(this.win, this.sessions, {
      onInstanceUpdated: (id, patch) => {
        const inst = this.findInstance(id);
        if (!inst) return;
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
    });

    this.createTray(iconPath);
    this.syncGlobalHotkeys();
    this.restartMemoryGuard();
    this.hibernateCheckTimer = setInterval(() => this.runAutoHibernation(), 45_000);
  }

  private createTray(iconPath?: string): void {
    if (!iconPath || this.tray) return;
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
    const interval = this.data.settings.lowEndMode ? 15_000 : 5_000;
    this.memoryGuard.start(
      interval,
      (snapshot) => {
        this.memory = snapshot;
        for (const inst of this.data.instances) {
          inst.memoryMb = snapshot.byInstanceId[inst.id];
        }
        this.pushState();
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
    const before = this.memoryGuard.getSnapshotNow(
      () => this.viewPool.getActivePids(),
      () => (this.shellView.webContents.isDestroyed() ? null : this.shellView.webContents.getOSProcessId())
    );

    // 1. Hibernate all hidden/background AI views (frees ~200-450MB each)
    const visible = this.getVisibleInstanceIds();
    let hibernatedCount = 0;
    for (const inst of this.data.instances) {
      if (!visible.has(inst.id) && !inst.hibernated) {
        this.viewPool.disposeView(inst.id);
        inst.hibernated = true;
        inst.isLoading = false;
        inst.audioPlaying = false;
        inst.memoryMb = undefined;
        hibernatedCount++;
      }
    }

    // 2. Destroy hidden helper views instead of keeping their Chromium renderers warm
    if (this.overlay.mode === 'none') this.disposeHelperView('overlay');
    if (!this.toast) this.disposeHelperView('toast');

    // 3. Flush & purge HTTP caches across every active session partition
    const partitions = new Set(this.data.instances.map((i) => i.partition));
    for (const p of partitions) {
      try {
        const ses = session.fromPartition(p);
        ses.flushStorageData();
        await ses.clearCache();
      } catch {
        // ignore cache clear failure
      }
    }

    // Brief settle so OS reclaims closed renderer working sets
    await new Promise((r) => setTimeout(r, 350));

    const after = this.memoryGuard.getSnapshotNow(
      () => this.viewPool.getActivePids(),
      () => (this.shellView.webContents.isDestroyed() ? null : this.shellView.webContents.getOSProcessId())
    );
    this.memory = after;
    for (const inst of this.data.instances) {
      inst.memoryMb = after.byInstanceId[inst.id];
    }
    const freedMb = Math.max(0, before.totalAppMb - after.totalAppMb);
    const msg =
      hibernatedCount > 0 || freedMb > 0
        ? `Optimized RAM: freed ~${freedMb} MB (slept ${hibernatedCount} hidden tab${hibernatedCount === 1 ? '' : 's'}, purged caches).`
        : 'Caches purged. All visible panes stay active.';
    this.showToast(msg, 'success');
    this.pushState();
    this.schedulePersist();
    return { freedMb, hibernatedCount, afterMb: after.totalAppMb };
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
    this.toastView.setBackgroundColor('#00000000');
    const toastHtml = this.resolveRendererHtml('toast.html');
    this.toastView.webContents.loadFile(toastHtml).catch(() => {});
    this.toastView.webContents.once('did-finish-load', () => {
      this.pushState();
    });
    return this.toastView;
  }

  private bindWindowEvents(): void {
    this.win.on('resize', () => {
      if (this.resizeTimer) clearTimeout(this.resizeTimer);
      this.resizeTimer = setTimeout(() => {
        this.resizeTimer = null;
        this.syncShellAndViews();
        this.sendContentSize();
        this.saveWindowBounds();
      }, 16);
    });

    this.win.on('move', () => {
      this.saveWindowBounds();
    });

    this.win.on('maximize', () => {
      this.isMaximized = true;
      this.syncShellAndViews();
      this.sendContentSize();
      this.pushState();
      this.saveWindowBounds();
    });

    this.win.on('unmaximize', () => {
      this.isMaximized = false;
      this.syncShellAndViews();
      this.sendContentSize();
      this.pushState();
      this.saveWindowBounds();
    });

    this.win.on('blur', () => {
      if (this.activeDrag) this.finishDividerDrag();
    });

    this.win.on('close', (e) => {
      if (!this.isQuitting && this.data.settings.minimizeToTray && this.tray) {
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
      if (this.hibernateCheckTimer) clearInterval(this.hibernateCheckTimer);
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this.tray) {
        this.tray.destroy();
        this.tray = null;
      }
      this.store.saveNow(this.data);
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
    const maximized = this.win.isMaximized();
    const b = maximized ? this.data.windowBounds : this.win.getBounds();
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
    const [width, height] = this.win.getContentSize();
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

  private getState(): AppState {
    return {
      instances: this.data.instances,
      topTabs: this.data.topTabs,
      activeTopTabId: this.data.activeTopTabId,
      focusedInstanceId: this.focusedInstanceId,
      presets: this.data.presets,
      customSites: this.data.customSites,
      customPrompts: this.data.customPrompts,
      recentPrompts: this.data.recentPrompts,
      snipHistory: this.data.snipHistory,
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
      globalSnipRegistered: this.globalSnipRegistered,
      lowEndActiveAtBoot: this.lowEndActiveAtBoot,
    };
  }

  private pushState(): void {
    const state = this.getState();
    if (this.shellView && !this.shellView.webContents.isDestroyed()) {
      this.shellView.webContents.send('state:changed', state);
    }
    if (this.overlayView && !this.overlayView.webContents.isDestroyed()) {
      this.overlayView.webContents.send('state:changed', state);
    }
    if (this.toastView && !this.toastView.webContents.isDestroyed()) {
      this.toastView.webContents.send('state:changed', state);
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
    this.toast = { id: makeId('toast'), message, tone, actionLabel, actionUrl };
    this.syncShellAndViews();
    this.pushState();
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.syncShellAndViews();
      if (this.data.settings.lowEndMode) {
        this.disposeHelperView('toast');
      }
      this.pushState();
    }, tone === 'warning' ? 9000 : 5000);
  }

  private isFluidEnabled(): boolean {
    return Boolean(this.data.settings.animations && !this.data.settings.lowEndMode);
  }

  private stopTween(): void {
    if (this.tweenTimer) {
      clearInterval(this.tweenTimer);
      this.tweenTimer = null;
    }
  }

  private applyAnimatedBounds(bottomReserve: number, findOffset: number): void {
    if (this.win.isDestroyed()) return;
    const [contentW, contentH] = this.win.getContentSize();
    const active = this.getActiveTopTab();
    if (!active) return;

    if (active.kind === 'single') {
      const inst = this.findInstance(active.instanceId);
      const v = inst ? this.viewPool.get(inst.id) : undefined;
      if (v) {
        const top = CHROME.TAB_BAR_HEIGHT + CHROME.TOOLBAR_HEIGHT + Math.round(findOffset);
        v.setBounds({
          x: 0,
          y: top,
          width: Math.max(100, contentW),
          height: Math.max(100, contentH - top),
        });
      }
      return;
    }

    const top = CHROME.TAB_BAR_HEIGHT + CHROME.TOOLBAR_HEIGHT + Math.round(findOffset);
    const usableH = Math.max(180, contentH - top - Math.round(bottomReserve));
    // Reuse computeWorkspaceLayout by shifting effective height to match animated bottom reserve
    const computed = computeWorkspaceLayout(
      contentW,
      top + usableH,
      active.layout,
      active.ratios,
      false,
      findOffset > 20
    );
    // Align exact slot top offset during tween when find bar is mid-slide
    const deltaTop = top - (CHROME.TAB_BAR_HEIGHT + CHROME.TOOLBAR_HEIGHT + (findOffset > 20 ? 40 : 0));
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
          height: Math.max(20, r.height - deltaTop),
        });
      }
    }
  }

  private animateChromeBars(targetBottom: number, targetFind: number): void {
    this.stopTween();
    const startBottom = this.animatedBottomReserve;
    const startFind = this.animatedFindOffset;
    if (!this.isFluidEnabled() || (startBottom === targetBottom && startFind === targetFind)) {
      this.animatedBottomReserve = targetBottom;
      this.animatedFindOffset = targetFind;
      this.syncShellAndViews();
      return;
    }

    const startTime = Date.now();
    const duration = 220;
    this.tweenTimer = setInterval(() => {
      const t = Math.min(1, (Date.now() - startTime) / duration);
      // easeOutCubic
      const ease = 1 - Math.pow(1 - t, 3);
      this.animatedBottomReserve = startBottom + (targetBottom - startBottom) * ease;
      this.animatedFindOffset = startFind + (targetFind - startFind) * ease;
      this.applyAnimatedBounds(this.animatedBottomReserve, this.animatedFindOffset);
      if (t >= 1) {
        this.stopTween();
        this.animatedBottomReserve = targetBottom;
        this.animatedFindOffset = targetFind;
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
        const [cw, ch] = this.win.getContentSize();
        const computed = computeWorkspaceLayout(cw, ch, ws.layout, ws.ratios, this.broadcastOpen, this.findBarOpen);
        const count = LAYOUT_SLOT_COUNT[ws.layout];
        for (let i = 0; i < count; i++) {
          const id = ws.slotInstanceIds[i];
          if (!id) continue;
          const v = this.viewPool.get(id);
          if (v && computed.slots[i]) v.setBounds(computed.slots[i].webRect);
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
    const [contentW, contentH] = this.win.getContentSize();
    this.shellView.setBounds({ x: 0, y: 0, width: contentW, height: contentH });

    const active = this.getActiveTopTab();
    const visibleTargets: Array<{ instance: AiInstance; rect: Rect }> = [];

    if (active?.kind === 'single') {
      const inst = this.findInstance(active.instanceId);
      if (inst && !inst.hibernated) {
        inst.lastActiveAt = Date.now();
        visibleTargets.push({
          instance: inst,
          rect: getSingleViewportRect(contentW, contentH, this.findBarOpen),
        });
      }
    } else if (active?.kind === 'workspace') {
      const computed = computeWorkspaceLayout(
        contentW,
        contentH,
        active.layout,
        active.ratios,
        this.broadcastOpen,
        this.findBarOpen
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
      const th = 68;
      const tx = Math.round((contentW - tw) / 2);
      const bottomOffset = this.broadcastOpen ? CHROME.BROADCAST_BAR_HEIGHT + 12 : 16;
      const ty = Math.max(82, contentH - th - bottomOffset);
      tv.setBounds({ x: tx, y: ty, width: tw, height: th });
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
          if (!this.globalSnipRegistered) this.startSnip();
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
    if (key === 'tab') {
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
      if (ws) {
        ws.slotInstanceIds[opts.assignWorkspaceSlot.slotIndex] = inst.id;
        this.data.activeTopTabId = ws.id;
        this.focusedInstanceId = inst.id;
        this.syncShellAndViews();
        this.pushState();
        this.schedulePersist();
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
    let safeTitle = title || url;
    try {
      safeTitle = title || new URL(url).hostname.replace(/^www\./, '');
    } catch {
      // keep raw
    }
    const inst = this.createInstanceRecord('web', {
      url,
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
    this.data.activeTopTabId = tab.id;
    if (tab.kind === 'single') {
      const inst = this.findInstance(tab.instanceId);
      if (inst?.hibernated) inst.hibernated = false;
      this.focusedInstanceId = tab.instanceId;
      this.broadcastOpen = false;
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
    this.data.topTabs.splice(idx, 1);
    this.cleanupOrphanInstances();

    if (this.data.activeTopTabId === tabId) {
      const next = this.data.topTabs[Math.max(0, idx - 1)] || this.data.topTabs[0];
      this.data.activeTopTabId = next?.id ?? null;
      this.focusedInstanceId = this.getDefaultFocusedInstance();
      if (!next || next.kind === 'single') this.broadcastOpen = false;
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
      case 'zoomIn':
        inst.zoomFactor = Math.min(2, Math.round((inst.zoomFactor + 0.1) * 10) / 10);
        wc.setZoomFactor(inst.zoomFactor);
        break;
      case 'zoomOut':
        inst.zoomFactor = Math.max(0.5, Math.round((inst.zoomFactor - 0.1) * 10) / 10);
        wc.setZoomFactor(inst.zoomFactor);
        break;
      case 'zoomReset':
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
    if (this.data.settings.lowEndMode) {
      this.disposeHelperView('overlay');
    }
    this.pushState();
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

    this.activeDrag = { workspaceId: active.id, dividerId };
    this.overlay = { mode: 'drag-shield', cursor };
    const overlayView = this.ensureOverlayView();
    const [contentW, contentH] = this.win.getContentSize();
    overlayView.setBounds({ x: 0, y: 0, width: contentW, height: contentH });
    this.win.contentView.addChildView(overlayView);
    if (!overlayView.webContents.isDestroyed()) {
      overlayView.webContents.send('state:changed', this.getState());
      overlayView.webContents.focus();
    }

    // 60 Hz main-side cursor polling for zero-drop smooth native view resizing
    this.dragTimer = setInterval(() => {
      if (!this.activeDrag || this.win.isDestroyed()) {
        this.finishDividerDrag();
        return;
      }
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab =>
          t.id === this.activeDrag!.workspaceId && t.kind === 'workspace'
      );
      if (!ws) {
        this.finishDividerDrag();
        return;
      }
      const pt = screen.getCursorScreenPoint();
      const cb = this.win.getContentBounds();
      const localX = pt.x - cb.x;
      const localY = pt.y - cb.y;

      ws.ratios = updateRatiosForPointer(
        ws.ratios,
        this.activeDrag.dividerId,
        localX,
        localY,
        cb.width,
        cb.height,
        this.broadcastOpen,
        this.findBarOpen
      );

      // Move AI WebContentsViews directly inside Main (no round-trip IPC echo!)
      const computed = computeWorkspaceLayout(
        cb.width,
        cb.height,
        ws.layout,
        ws.ratios,
        this.broadcastOpen,
        this.findBarOpen
      );
      const count = LAYOUT_SLOT_COUNT[ws.layout];
      for (let i = 0; i < count; i++) {
        const id = ws.slotInstanceIds[i];
        if (!id) continue;
        const v = this.viewPool.get(id);
        if (v && computed.slots[i]) {
          v.setBounds(computed.slots[i].webRect);
        }
      }

      if (!this.shellView.webContents.isDestroyed()) {
        this.shellView.webContents.send('layout:liveRatios', {
          workspaceId: ws.id,
          ratios: ws.ratios,
        });
      }
    }, 16);
  }

  private finishDividerDrag(): void {
    if (this.dragTimer) {
      clearInterval(this.dragTimer);
      this.dragTimer = null;
    }
    if (!this.activeDrag && this.overlay.mode !== 'drag-shield') return;
    this.activeDrag = null;
    this.overlay = { mode: 'none' };
    this.syncShellAndViews();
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
    if (this.snipWin && !this.snipWin.isDestroyed()) return;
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
        resizable: false,
        movable: false,
        minimizable: false,
        maximizable: false,
        fullscreenable: true,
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
      snipView.setBounds({ x: 0, y: 0, width: b.width, height: b.height });

      this.snipWin = snipWin;
      this.snipView = snipView;

      snipWin.on('closed', () => {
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
      snipWin.focus();
      snipView.webContents.focus();
    } catch {
      this.closeSnipWindow();
      this.showToast('Screen capture failed on this display.', 'warning');
    }
  }

  private recordRecentPrompt(text: string): void {
    const clean = text.trim();
    if (!clean) return;
    this.data.recentPrompts = [
      clean,
      ...this.data.recentPrompts.filter((p) => p !== clean),
    ].slice(0, 15);
    this.schedulePersist();
  }

  private registerIpc(): void {
    ipcMain.handle('state:get', () => this.getState());
    ipcMain.handle('window:getContentSize', () => {
      const [width, height] = this.win.getContentSize();
      return { width, height };
    });
    ipcMain.handle('window:minimize', () => this.win.minimize());
    ipcMain.handle('window:toggleMaximize', () => {
      if (this.win.isMaximized()) this.win.unmaximize();
      else this.win.maximize();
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
      ws.slotInstanceIds[slotIndex] = instanceId;
      if (instanceId) {
        const inst = this.findInstance(instanceId);
        if (inst?.hibernated) inst.hibernated = false;
        this.focusedInstanceId = instanceId;
      }
      const count = LAYOUT_SLOT_COUNT[ws.layout];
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
      fs.writeFileSync(res.filePath, JSON.stringify(payload, null, 2), 'utf-8');
      this.showToast('Exported workspaces & prompts (no cookies/passwords included).', 'success');
      return { ok: true, path: res.filePath };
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
        if (Array.isArray(parsed.customSites)) this.data.customSites = parsed.customSites;
        if (Array.isArray(parsed.customPrompts)) this.data.customPrompts = parsed.customPrompts;
        if (parsed.settings) this.data.settings = { ...this.data.settings, ...parsed.settings };
        this.pushState();
        this.schedulePersist();
        this.showToast('Imported workspaces & prompts.', 'success');
        return { ok: true };
      } catch (err) {
        return { ok: false, error: String(err) };
      }
    });

    ipcMain.handle('instance:close', (_e, instanceId: string) => {
      for (const tab of [...this.data.topTabs]) {
        if (tab.kind === 'single' && tab.instanceId === instanceId) {
          this.data.topTabs = this.data.topTabs.filter((t) => t.id !== tab.id);
        } else if (tab.kind === 'workspace') {
          tab.slotInstanceIds = tab.slotInstanceIds.map((id) => (id === instanceId ? null : id));
        }
      }
      this.viewPool.disposeView(instanceId);
      this.data.instances = this.data.instances.filter((i) => i.id !== instanceId);
      if (!this.data.topTabs.some((t) => t.id === this.data.activeTopTabId)) {
        this.data.activeTopTabId = this.data.topTabs[0]?.id ?? null;
      }
      this.focusedInstanceId = this.getDefaultFocusedInstance();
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
        target = target.includes('.') ? `https://${target}` : `https://duckduckgo.com/?q=${encodeURIComponent(target)}`;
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

    ipcMain.handle('external:chrome', (_e, url: string) => {
      const launched = openUrlInChromeApp(url);
      this.showToast(
        launched ? 'Opened in an external Chrome app window.' : 'Opened in your default browser.',
        'info'
      );
    });
    ipcMain.handle('external:system', (_e, url: string) => {
      shell.openExternal(url);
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
      if (this.data.settings.lowEndMode) this.disposeHelperView('toast');
      this.pushState();
    });

    ipcMain.on('layout:dragStart', (_e, dividerId: DividerId, cursor: string) =>
      this.startDividerDrag(dividerId, cursor)
    );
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
            if (!v.webContents.isDestroyed()) v.webContents.paste();
          }, 40);
          return;
        }
      }
      this.showToast('Prompt copied — click a message box and press Ctrl+V.', 'info');
    });
    ipcMain.handle('prompt:broadcastPaste', async (_e, text: string, targetIds: string[]) => {
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      let pastedCount = 0;
      for (const id of targetIds) {
        const v = this.viewPool.get(id);
        if (!v) continue;
        v.webContents.focus();
        await new Promise((r) => setTimeout(r, 70));
        if (!v.webContents.isDestroyed()) {
          v.webContents.paste();
          pastedCount++;
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      this.showToast(
        `Copied & pasted into ${pastedCount} pane${pastedCount === 1 ? '' : 's'} (click Send in each AI).`,
        'success'
      );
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

      let target = this.data.instances.find((i) => i.providerId === providerId);
      if (!target) {
        const createdId = this.createAiTab(providerId);
        target = this.findInstance(createdId);
      } else {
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
        const v = this.viewPool.ensureView(target);
        setTimeout(() => {
          if (!v.webContents.isDestroyed()) {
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
        const parentForDialog = this.snipWin && !this.snipWin.isDestroyed() ? this.snipWin : this.win;
        const saved = await this.snip.saveCropToFile(parentForDialog, crop, annotatedDataUrl);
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
              if (!v.webContents.isDestroyed()) {
                v.webContents.focus();
                v.webContents.paste();
              }
            }, 90);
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
            if (!v.webContents.isDestroyed()) {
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
      fs.copyFileSync(item.filePath, res.filePath);
      this.showToast('Screenshot exported.', 'success');
      return { ok: true, path: res.filePath };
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

      let target = this.data.instances.find((i) => i.providerId === providerId);
      if (!target) {
        target = this.findInstance(this.createAiTab(providerId));
      } else {
        target.hibernated = false;
        if (!this.getVisibleInstanceIds().has(target.id)) {
          this.promoteInstanceToSingle(target.id);
        }
      }
      if (target) {
        this.focusedInstanceId = target.id;
        const v = this.viewPool.ensureView(target);
        setTimeout(() => {
          if (!v.webContents.isDestroyed()) {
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
      if (!/^https?:\/\//i.test(cleanUrl)) cleanUrl = `https://${cleanUrl}`;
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
  }
}
