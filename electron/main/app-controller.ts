import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import v8 from 'v8';
import vm from 'vm';
import { execFile } from 'child_process';
import { pathToFileURL } from 'url';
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
  systemPreferences,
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
  VaultFileCategory,
  VaultFileItem,
  WorkspaceTopTab,
} from '../../shared/types';
import { isCrostiniLinux, isWaylandOzone } from './linux-env';
import { ANTIGRAVITY_HUB_URL, LocalIntegrations } from './local-integrations';
import { MemoryGuard } from './memory-guard';
import { PersistedData, PersistenceStore } from './persistence-store';
import { openUrlInChromeApp, SessionRegistry } from './session-registry';
import { SnipService } from './snip-service';
import { UpdateService } from './update-service';
import { ViewPool } from './view-pool';

let cachedMainGc: (() => void) | null | undefined;
function triggerMainGc(): boolean {
  try {
    if (cachedMainGc === undefined) {
      v8.setFlagsFromString('--expose_gc');
      const fn = vm.runInNewContext('gc');
      cachedMainGc = typeof fn === 'function' ? (fn as () => void) : null;
    }
    if (cachedMainGc) {
      cachedMainGc();
      return true;
    }
  } catch {
    cachedMainGc = null;
  }
  return false;
}

const SYNC_SCROLL_INSTALL_JS = `(() => {
  if (window.__faSyncScroll && window.__faSyncScroll.ver === 4) return true;
  if (window.__faSyncScroll && typeof window.__faSyncScroll.cleanup === 'function') {
    window.__faSyncScroll.cleanup();
  }
  const EXCLUDED_SELECTOR = 'nav, aside, [role="navigation"], [role="listbox"], [role="menu"], pre, code, textarea, select';
  function isExcluded(el) {
    try { return Boolean(el && el.closest && el.closest(EXCLUDED_SELECTOR)); } catch { return false; }
  }
  function isMainScroller(el) {
    if (!el) return false;
    if (el === document.scrollingElement || el === document.documentElement || el === document.body) {
      return el.scrollHeight > el.clientHeight + 24;
    }
    if (isExcluded(el)) return false;
    if (el.clientHeight < Math.max(120, window.innerHeight * 0.35)) return false;
    if (el.clientWidth < Math.max(180, window.innerWidth * 0.32)) return false;
    if (el.scrollHeight <= el.clientHeight + 24) return false;
    const oy = getComputedStyle(el).overflowY;
    return oy === 'auto' || oy === 'scroll' || oy === 'overlay';
  }
  function findPrimaryScroller() {
    let best = null;
    let bestScore = 0;
    const se = document.scrollingElement;
    if (se && se.scrollHeight > se.clientHeight + 24) {
      best = se;
      bestScore = se.clientWidth * se.clientHeight * 0.65;
    }
    const stack = [document.body];
    let seen = 0;
    while (stack.length && seen < 1800) {
      const node = stack.pop();
      if (!node) continue;
      seen++;
      if (isMainScroller(node)) {
        const area = node.clientWidth * node.clientHeight;
        // Prefer wide centered chat thread containers over narrow side panes
        const rect = node.getBoundingClientRect ? node.getBoundingClientRect() : null;
        const centeredBonus = rect && rect.left + rect.width / 2 > window.innerWidth * 0.28 && rect.left + rect.width / 2 < window.innerWidth * 0.78 ? 1.35 : 0.85;
        const score = area * (node.clientWidth > window.innerWidth * 0.45 ? 1.4 : 0.9) * centeredBonus;
        if (score > bestScore) { best = node; bestScore = score; }
      }
      const ch = node.children;
      if (ch) { for (let i = 0; i < ch.length; i++) stack.push(ch[i]); }
      if (node.shadowRoot && node.shadowRoot.children) {
        const sc = node.shadowRoot.children;
        for (let i = 0; i < sc.length; i++) stack.push(sc[i]);
      }
    }
    return best || document.scrollingElement || document.documentElement;
  }
  const nowMono = () => performance.timeOrigin + performance.now();
  const st = {
    ver: 4,
    writeUntil: 0,
    lastUserInputAt: 0,
    lastEl: null,
    lastScrollTop: 0,
    lastScrollHeight: 0,
    pendingDelta: 0,
    lastTs: 0,
    targetEl: null,
    goalPos: 0,
    curPos: 0,
    rafId: 0,
    lastFrameAt: 0,
    cleanup: null,
    addDelta: null,
    takeDelta: null,
    cancelGlide: null,
  };
  const markInput = (ev) => {
    if (ev && ev.type === 'keydown') {
      const k = ev.key;
      if (!['ArrowDown','ArrowUp','PageDown','PageUp',' ','Home','End'].includes(k)) return;
    }
    st.lastUserInputAt = Date.now();
  };
  st.cancelGlide = () => {
    if (st.rafId) {
      cancelAnimationFrame(st.rafId);
      st.rafId = 0;
    }
    st.lastFrameAt = 0;
  };
  const stepGlide = (now) => {
    st.rafId = 0;
    const el = st.targetEl && document.contains(st.targetEl) ? st.targetEl : findPrimaryScroller();
    if (!el) return;
    const max = Math.max(0, el.scrollHeight - el.clientHeight);
    if (st.goalPos > max) st.goalPos = max;
    if (st.goalPos < 0) st.goalPos = 0;
    const dt = st.lastFrameAt ? Math.min(48, Math.max(4, now - st.lastFrameAt)) : 16.6;
    st.lastFrameAt = now;
    const diff = st.goalPos - st.curPos;
    if (Math.abs(diff) < 0.75) {
      st.curPos = st.goalPos;
      st.writeUntil = Date.now() + 90;
      const finalTop = Math.round(st.goalPos);
      if (typeof el.scrollTo === 'function') el.scrollTo({ top: finalTop, behavior: 'instant' });
      else el.scrollTop = finalTop;
      st.lastScrollTop = el.scrollTop;
      st.lastScrollHeight = el.scrollHeight;
      st.lastFrameAt = 0;
      return;
    }
    const alpha = 1 - Math.exp(-dt / 42);
    st.curPos += diff * alpha;
    st.writeUntil = Date.now() + 90;
    if (typeof el.scrollTo === 'function') el.scrollTo({ top: st.curPos, behavior: 'instant' });
    else el.scrollTop = st.curPos;
    st.lastScrollTop = el.scrollTop;
    st.lastScrollHeight = el.scrollHeight;
    st.rafId = requestAnimationFrame(stepGlide);
  };
  const onScroll = (ev) => {
    if (Date.now() < st.writeUntil) return;
    const t = ev.target;
    const el = t === document || t === window ? (document.scrollingElement || document.documentElement) : t;
    if (!isMainScroller(el)) return;
    const curTop = el.scrollTop;
    const curH = el.scrollHeight;
    // Reset baseline when switching containers so no huge bogus delta fires
    if (st.lastEl !== el) {
      st.lastEl = el;
      st.lastScrollTop = curTop;
      st.lastScrollHeight = curH;
      st.curPos = curTop;
      st.goalPos = curTop;
      return;
    }
    const delta = curTop - st.lastScrollTop;
    st.lastScrollTop = curTop;
    st.lastScrollHeight = curH;
    // Only relay real user scrolls (wheel/trackpad/touch/scrollbar-drag/key), never AI streaming auto-scroll
    if (Date.now() - st.lastUserInputAt > 1400) return;
    if (Math.abs(delta) < 0.5 || Math.abs(delta) > el.clientHeight * 3) return;
    st.cancelGlide();
    st.curPos = curTop;
    st.goalPos = curTop;
    st.pendingDelta += delta;
    st.lastTs = nowMono();
  };
  st.addDelta = (deltaPx) => {
    if (typeof deltaPx !== 'number' || !Number.isFinite(deltaPx) || Math.abs(deltaPx) < 0.5) return false;
    let target = st.lastEl && document.contains(st.lastEl) && isMainScroller(st.lastEl) ? st.lastEl : null;
    if (!target) target = findPrimaryScroller();
    if (!target) return false;
    const max = Math.max(0, target.scrollHeight - target.clientHeight);
    if (max <= 0) return false;
    st.lastEl = target;
    st.targetEl = target;
    if (!st.rafId) {
      st.curPos = target.scrollTop;
      st.goalPos = target.scrollTop;
    }
    st.goalPos = Math.max(0, Math.min(max, st.goalPos + deltaPx));
    st.lastScrollTop = target.scrollTop;
    st.lastScrollHeight = target.scrollHeight;
    if (!st.rafId) {
      st.lastFrameAt = 0;
      st.rafId = requestAnimationFrame(stepGlide);
    }
    return true;
  };
  st.takeDelta = () => {
    const d = st.pendingDelta;
    const ts = st.lastTs;
    st.pendingDelta = 0;
    return { delta: d, ts };
  };
  st.cleanup = () => {
    st.cancelGlide();
    document.removeEventListener('scroll', onScroll, { capture: true });
    document.removeEventListener('wheel', markInput, { capture: true });
    document.removeEventListener('touchstart', markInput, { capture: true });
    document.removeEventListener('touchmove', markInput, { capture: true });
    document.removeEventListener('pointerdown', markInput, { capture: true });
    document.removeEventListener('keydown', markInput, { capture: true });
    delete window.__faSyncScroll;
  };
  document.addEventListener('scroll', onScroll, { capture: true, passive: true });
  document.addEventListener('wheel', markInput, { capture: true, passive: true });
  document.addEventListener('touchstart', markInput, { capture: true, passive: true });
  document.addEventListener('touchmove', markInput, { capture: true, passive: true });
  document.addEventListener('pointerdown', markInput, { capture: true, passive: true });
  document.addEventListener('keydown', markInput, { capture: true, passive: true });
  window.__faSyncScroll = st;
  return true;
})()`;

const SYNC_SCROLL_POLL_JS = `(() => {
  if (!window.__faSyncScroll || window.__faSyncScroll.ver !== 4) return null;
  return window.__faSyncScroll.takeDelta();
})()`;

const VAULT_IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.bmp', '.ico']);
const VAULT_DOC_EXTS = new Set(['.pdf', '.doc', '.docx', '.odt', '.rtf', '.txt', '.md', '.csv', '.xls', '.xlsx', '.ppt', '.pptx', '.epub']);
const VAULT_CODE_EXTS = new Set(['.js', '.ts', '.tsx', '.jsx', '.py', '.java', '.go', '.rs', '.c', '.cpp', '.h', '.cs', '.rb', '.php', '.sh', '.bash', '.ps1', '.bat', '.json', '.yaml', '.yml', '.toml', '.xml', '.html', '.css', '.scss', '.sql', '.env', '.ini', '.log']);
const VAULT_TEXT_READ_EXTS = new Set(['.txt', '.md', '.csv', ...VAULT_CODE_EXTS]);

function classifyVaultCategory(ext: string): VaultFileCategory {
  const e = ext.toLowerCase();
  if (VAULT_IMAGE_EXTS.has(e)) return 'image';
  if (VAULT_CODE_EXTS.has(e)) return 'code';
  if (VAULT_DOC_EXTS.has(e)) return 'doc';
  return 'other';
}

const SYNC_SCROLL_CLEANUP_JS = `(() => {
  if (window.__faSyncScroll && typeof window.__faSyncScroll.cleanup === 'function') {
    window.__faSyncScroll.cleanup();
  }
})()`;

const FOCUS_COMPOSER_JS = `(() => {
  try {
    if (location.hostname === 'accounts.google.com' && /rejected/i.test(location.pathname)) return false;
    const isVisible = (el) => {
      if (!el || el.disabled || el.readOnly) return false;
      const r = el.getBoundingClientRect();
      const cs = getComputedStyle(el);
      return r.width > 40 && r.height > 14 && cs.visibility !== 'hidden' && cs.display !== 'none';
    };
    const active = document.activeElement;
    if (active && (active.tagName === 'TEXTAREA' || active.isContentEditable || (active.tagName === 'INPUT' && /^(text|search|)$/i.test(active.type || ''))) && isVisible(active)) {
      return true;
    }
    const sel = 'textarea:not([disabled]):not([readonly]), [contenteditable="true"]:not([contenteditable="false"]), [role="textbox"][contenteditable="true"], input[type="text"]:not([disabled]):not([readonly])';
    const cands = Array.from(document.querySelectorAll(sel)).filter(isVisible);
    if (!cands.length) return false;
    const target = cands[cands.length - 1];
    target.focus();
    return true;
  } catch {
    return false;
  }
})()`;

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
  private updater!: UpdateService;
  private updateCheckTimer: NodeJS.Timeout | null = null;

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
  private lastShellBounds: Rect | null = null;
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
  private syncScrollActive = false;
  private syncScrollTimer: NodeJS.Timeout | null = null;
  private syncScrollSeenTs = new Map<string, number>();
  private syncScrollBusy = false;
  private syncScrollLastActiveAt = 0;
  private miniMode = false;
  private preMiniBounds: Rect | null = null;
  private preMiniMaximized = false;
  private preMiniTabCollapsed = false;

  constructor(store: PersistenceStore, lowEndActiveAtBoot = false) {
    this.store = store;
    this.lowEndActiveAtBoot = lowEndActiveAtBoot;
    this.data = store.load();
    this.focusedInstanceId = this.getDefaultFocusedInstance();
  }

  private clampBoundsToWorkArea(bounds: Rect): Rect {
    const display = screen.getDisplayMatching(bounds);
    const wa = display.workArea;
    const width = Math.max(
      Math.max(480, Math.min(CHROME.MIN_WINDOW_W, wa.width)),
      Math.min(bounds.width, wa.width)
    );
    const height = Math.max(
      Math.max(360, Math.min(CHROME.MIN_WINDOW_H, wa.height)),
      Math.min(bounds.height, wa.height)
    );
    const maxX = wa.x + wa.width - width;
    const maxY = wa.y + wa.height - height;
    const x = Math.min(Math.max(bounds.x, wa.x), Math.max(wa.x, maxX));
    const y = Math.min(Math.max(bounds.y, wa.y), Math.max(wa.y, maxY));
    return { x: Math.round(x), y: Math.round(y), width: Math.round(width), height: Math.round(height) };
  }

  start(): void {
    const iconPath = this.resolveIconPath();
    const saved = this.data.windowBounds;
    const primary = screen.getPrimaryDisplay().workArea;
    let winW = Math.min(saved?.width || CHROME.DEFAULT_WINDOW_W, primary.width);
    let winH = Math.min(saved?.height || CHROME.DEFAULT_WINDOW_H, primary.height);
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
      } else {
        const clamped = this.clampBoundsToWorkArea({ x: winX, y: winY, width: winW, height: winH });
        winX = clamped.x;
        winY = clamped.y;
        winW = clamped.width;
        winH = clamped.height;
      }
    }

    const initAppearance = this.data.settings.themeAppearance || 'dark';
    nativeTheme.themeSource =
      initAppearance === 'light' ? 'light' : initAppearance === 'dark' ? 'dark' : 'system';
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

    // Unified single-renderer app chrome view (tabs, toolbar, overlays, Vault, Settings, Capsule & toasts)
    // Keeping all chrome in 1 WebContentsView saves ~230 MB PSS (~370 MB RSS) vs separate overlay/toast processes.
    this.shellView = new WebContentsView({
      webPreferences: {
        preload: preloadPath,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: true,
      },
    });
    this.shellView.setBackgroundColor(this.isSoftwareLinux() ? stripBg : '#00000000');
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
      onSendSelection: (sourceId, text, target) => {
        this.handleSendSelection(sourceId, text, target);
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
    if (this.data.settings.autoBackupEnabled) {
      this.store.runBackup(this.data, false);
    }
    this.updater = new UpdateService((snap) => {
      if (this.shellView && !this.shellView.webContents.isDestroyed()) {
        this.shellView.webContents.send('update:changed', snap);
      }
    });
    if (this.data.settings.autoCheckUpdates) {
      this.updateCheckTimer = setTimeout(async () => {
        this.updateCheckTimer = null;
        if (this.win.isDestroyed()) return;
        const res = await this.updater.check(this.data.settings.updateRepo, true);
        if (res.status === 'available' && res.latestVersion) {
          this.showToast(
            `Update v${res.latestVersion} is available for For All.`,
            'info',
            'View Update',
            'internal:updates'
          );
        }
      }, 8_000);
    }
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

  private isSoftwareLinux(): boolean {
    return (
      process.platform === 'linux' &&
      Boolean(
        this.data.settings.softwareRendering ||
          process.env.FOR_ALL_SOFTWARE === '1' ||
          process.argv.includes('--disable-gpu')
      )
    );
  }

  private getStripBgColor(): string {
    return resolvePalette(
      this.data.settings.theme,
      this.data.settings.themeAppearance,
      nativeTheme.shouldUseDarkColors
    ).palette.stripBg;
  }

  private applyThemeBackground(): void {
    const appearance = this.data.settings.themeAppearance || 'dark';
    nativeTheme.themeSource =
      appearance === 'light' ? 'light' : appearance === 'dark' ? 'dark' : 'system';
    const bg = this.getStripBgColor();
    if (!this.win.isDestroyed()) this.win.setBackgroundColor(bg);
    if (!this.shellView.webContents.isDestroyed()) {
      this.shellView.setBackgroundColor(this.isSoftwareLinux() ? bg : '#00000000');
    }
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

  private async trimLiveMemoryQuietly(): Promise<number> {
    // Only attach CDP memory purge to AI WebContentsViews (never shellView — attaching DevTools
    // inspector to our tiny 58 MB UI renderer adds ~10–15 MB of permanent C++ inspector overhead!).
    const purgedCount = await this.viewPool.purgeLiveViewsMemory();
    triggerMainGc();
    return purgedCount;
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

      // 1. Hibernate all hidden/background AI views (respecting Auto-Hibernate Shield) + sweep orphans
      const visible = this.getVisibleInstanceIds();
      const shielded = new Set(this.data.settings.neverHibernateProviderIds || []);
      let hibernatedCount = 0;
      const disposedPids: number[] = [];
      for (const inst of this.data.instances) {
        if (!visible.has(inst.id) && !shielded.has(inst.providerId)) {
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
      const keepPoolIds = new Set<string>(visible);
      for (const inst of this.data.instances) {
        if (shielded.has(inst.providerId)) keepPoolIds.add(inst.id);
      }
      hibernatedCount += this.viewPool.disposeAllExcept(keepPoolIds);

      // 2. Flush storage & purge HTTP + V8 bytecode caches on AI partitions ONLY (skip defaultSession,
      //    which only hosts local file:// shell UI and otherwise allocates temporary buffers in shellView).
      const sessionsToClean = new Set<Electron.Session>();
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

      // 3. Real Chromium V8/Blink heap purge + critical memory pressure on live AI views + main V8 GC
      const purgedViews = await this.trimLiveMemoryQuietly();

      // 4. Wait briefly for disposed renderer PIDs to exit and OS pages to reclaim before re-measuring
      const waitEnd = Date.now() + (disposedPids.length > 0 ? 1200 : 350);
      while (Date.now() < waitEnd) {
        await new Promise((r) => setTimeout(r, 120));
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
      const purgedNote = purgedViews > 0 ? `, trimmed ${purgedViews} view${purgedViews === 1 ? '' : 's'}` : '';
      const msg =
        hibernatedCount > 0
          ? `RAM optimized: ${beforeMb} → ${afterMb} MB (−${freedMb} MB · slept ${hibernatedCount} tab${hibernatedCount === 1 ? '' : 's'}${purgedNote}).`
          : freedMb > 0
            ? `RAM optimized: ${beforeMb} → ${afterMb} MB (−${freedMb} MB${purgedNote} & purged caches).`
            : `RAM optimized: ${afterMb} MB (V8/Blink heaps & caches purged; active pane${visible.size === 1 ? '' : 's'} kept live).`;
      this.showToast(msg, 'success');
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

    this.win.on('minimize', () => {
      if (this.data.settings.lowEndMode) {
        void this.trimLiveMemoryQuietly();
      }
    });

    this.win.on('close', (e) => {
      if (!this.isQuitting && this.data.settings.minimizeToTray && this.tray && this.traySupported) {
        e.preventDefault();
        this.win.hide();
        if (this.data.settings.lowEndMode) {
          void this.trimLiveMemoryQuietly();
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
      if (this.hibernateCheckTimer) clearInterval(this.hibernateCheckTimer);
      if (this.syncScrollTimer) clearTimeout(this.syncScrollTimer);
      if (this.updateCheckTimer) clearTimeout(this.updateCheckTimer);
      if (this.toastTimer) clearTimeout(this.toastTimer);
      if (this.tray) {
        this.tray.destroy();
        this.tray = null;
      }
      this.store.saveNow(this.data);
      this.localTools.dispose();
      this.viewPool.disposeAll();
      if (!this.shellView.webContents.isDestroyed()) {
        this.shellView.webContents.close({ waitForBeforeUnload: false });
      }
    });
  }

  private saveWindowBounds(): void {
    if (this.win.isDestroyed()) return;
    if (this.miniMode) {
      // Never persist the temporary 440x640 Mini Companion bounds as the main window size
      if (this.preMiniBounds) {
        this.data.windowBounds = {
          ...this.preMiniBounds,
          maximized: this.preMiniMaximized,
        };
        this.schedulePersist(400);
      }
      return;
    }
    const maximized = this.win.isMaximized() || (this.isCrostini && this.manualMaximized);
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
      vaultFiles: this.data.vaultFiles,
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
      syncScrollActive: this.syncScrollActive,
      miniMode: this.miniMode,
      ...this.store.getBackupInfo(),
      update: this.updater
        ? this.updater.getState()
        : {
            status: 'idle',
            currentVersion: app.getVersion(),
            repo: this.data.settings.updateRepo || 'Piedusty/For-All',
            downloadProgress: 0,
          },
    };
  }

  private pushState(): void {
    if (this.shellView && !this.shellView.webContents.isDestroyed()) {
      const state = this.getState(this.overlay.mode === 'history');
      this.shellView.webContents.send('state:changed', state);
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
    this.pushState();
    this.toastTimer = setTimeout(() => {
      this.toast = null;
      this.pushState();
    }, tone === 'warning' ? 9000 : 5000);
  }

  private isFluidEnabled(): boolean {
    // Skip 60Hz Main-process setBounds tweens on Crostini (Sommelier round-trips stutter badly)
    if (this.isCrostini || this.data.settings.lowEndMode) return false;
    const mode =
      this.data.settings.animationsMode === 'on' ||
      this.data.settings.animationsMode === 'system' ||
      this.data.settings.animationsMode === 'off'
        ? this.data.settings.animationsMode
        : this.data.settings.animations === false
          ? 'off'
          : 'on';
    if (mode === 'off') return false;
    if (mode === 'system') {
      try {
        if (systemPreferences.getAnimationSettings?.()?.prefersReducedMotion) return false;
      } catch {
        // ignore unsupported platform call
      }
    }
    return true;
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

    // Single-renderer z-order: raise shellView above AI views when an overlay/capsule/drag-shield is active,
    // and place it at index 0 behind AI views otherwise (zero extra Chromium processes, zero reload!).
    const topmostOverlay = this.overlay.mode !== 'none' ? this.shellView : null;
    this.viewPool.applyLayout(visibleTargets, topmostOverlay);
    if (this.overlay.mode === 'none' && !this.win.isDestroyed()) {
      const idx = this.win.contentView.children.indexOf(this.shellView);
      if (idx !== 0) {
        this.win.contentView.addChildView(this.shellView, 0);
      }
    }
  }

  private runAutoHibernation(): void {
    const mins = this.data.settings.lowEndMode
      ? Math.min(this.data.settings.hibernateAfterMinutes || 3, 3)
      : this.data.settings.hibernateAfterMinutes;
    if (!mins || mins <= 0) return;
    const cutoff = Date.now() - mins * 60_000;
    const visible = this.getVisibleInstanceIds();
    const shielded = new Set(this.data.settings.neverHibernateProviderIds || []);
    let changed = false;
    for (const inst of this.data.instances) {
      if (
        !visible.has(inst.id) &&
        !shielded.has(inst.providerId) &&
        !inst.hibernated &&
        inst.lastActiveAt < cutoff
      ) {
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
    if (this.data.settings.lowEndMode && (changed || this.win.isMinimized())) {
      void this.trimLiveMemoryQuietly();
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

  private handleSendSelection(sourceId: string, text: string, target: string): void {
    const clean = text.trim();
    if (!clean) return;
    const source = this.findInstance(sourceId);
    const sourceAi = source?.name || 'AI';
    const accent = source?.accent || '#f3ad90';

    if (target === 'scratchpad') {
      this.data.scratchpadCards.unshift({
        id: makeId('card'),
        title: `${sourceAi} · ${clean.slice(0, 38).replace(/\s+/g, ' ')}`,
        sourceAi,
        accent,
        content: clean,
        createdAt: Date.now(),
      });
      this.data.scratchpadCards = this.data.scratchpadCards.slice(0, 40);
      this.showToast(`Pinned selection from ${sourceAi} to Scratchpad.`, 'success');
      this.pushState();
      this.schedulePersist();
      return;
    }

    if (target === 'optimizer') {
      this.openOverlay({ mode: 'optimizer', initialText: clean });
      return;
    }

    clipboard.writeText(clean);
    this.recordRecentPrompt(clean);
    if (target === 'gemini') {
      this.showToast(
        'Selection copied! Open Gemini in Chrome and press Ctrl+V.',
        'warning',
        'Open in Chrome',
        'https://gemini.google.com/app'
      );
      return;
    }
    let dest = this.data.instances.find((i) => i.providerId === target);
    let needsLoad = false;
    if (!dest) {
      dest = this.findInstance(this.createAiTab(target));
      needsLoad = true;
    } else {
      if (dest.hibernated) needsLoad = true;
      dest.hibernated = false;
      if (!this.getVisibleInstanceIds().has(dest.id)) {
        this.promoteInstanceToSingle(dest.id);
      } else {
        this.focusedInstanceId = dest.id;
        this.syncShellAndViews();
        this.pushState();
      }
    }
    if (dest) {
      if (needsLoad) {
        this.showToast(`Opened ${dest.name} & copied selection — press Ctrl+V once loaded.`, 'info');
        return;
      }
      const v = this.viewPool.ensureView(dest);
      setTimeout(async () => {
        if (this.win.isDestroyed() || v.webContents.isDestroyed()) return;
        let hasComposer = false;
        try {
          hasComposer = Boolean(await v.webContents.executeJavaScript(FOCUS_COMPOSER_JS, false));
        } catch {
          hasComposer = false;
        }
        if (hasComposer && !this.win.isDestroyed() && !v.webContents.isDestroyed()) {
          v.webContents.focus();
          v.webContents.paste();
          this.showToast(`Sent selection to ${dest.name}.`, 'success');
        } else {
          this.showToast(`Selection copied — no message box found in ${dest.name}.`, 'warning');
        }
      }, 110);
    }
  }

  private toggleSyncScroll(force?: boolean): void {
    const next = force !== undefined ? force : !this.syncScrollActive;
    this.syncScrollActive = next;
    this.syncScrollSeenTs.clear();
    if (this.syncScrollTimer) {
      clearTimeout(this.syncScrollTimer);
      this.syncScrollTimer = null;
    }
    if (next) {
      this.syncScrollBusy = false;
      this.syncScrollLastActiveAt = Date.now();
      const scheduleNext = () => {
        if (!this.syncScrollActive || this.win.isDestroyed()) return;
        const minimizedOrHidden = this.win.isMinimized() || !this.win.isVisible();
        const activeRecently = Date.now() - this.syncScrollLastActiveAt < 650;
        const delay = minimizedOrHidden ? 280 : activeRecently ? 20 : 100;
        this.syncScrollTimer = setTimeout(() => {
          this.syncScrollTimer = null;
          tick();
        }, delay);
      };
      const tick = async () => {
        if (!this.syncScrollActive || this.win.isDestroyed()) return;
        if (this.syncScrollBusy || this.win.isMinimized() || !this.win.isVisible()) {
          scheduleNext();
          return;
        }
        const active = this.getActiveTopTab();
        if (!active || active.kind !== 'workspace') {
          scheduleNext();
          return;
        }
        const count = LAYOUT_SLOT_COUNT[active.layout];
        const ids = active.slotInstanceIds
          .slice(0, count)
          .filter((x): x is string => Boolean(x));
        if (ids.length < 2) {
          scheduleNext();
          return;
        }
        this.syncScrollBusy = true;
        try {
          let newestId: string | null = null;
          let newestTs = 0;
          let newestDelta = 0;
          await Promise.all(
            ids.map(async (id) => {
              const v = this.viewPool.get(id);
              if (!v || v.webContents.isDestroyed()) return;
              try {
                let res = (await v.webContents.executeJavaScript(SYNC_SCROLL_POLL_JS, false)) as {
                  delta: number;
                  ts: number;
                } | null;
                if (!res) {
                  await v.webContents.executeJavaScript(SYNC_SCROLL_INSTALL_JS, false);
                  res = (await v.webContents.executeJavaScript(SYNC_SCROLL_POLL_JS, false)) as {
                    delta: number;
                    ts: number;
                  } | null;
                }
                if (!res || !res.delta || Math.abs(res.delta) < 0.5) return;
                if (res.ts >= newestTs) {
                  newestTs = res.ts;
                  newestId = id;
                  newestDelta = res.delta;
                }
              } catch {
                // ignore frame/navigation errors
              }
            })
          );
          if (newestId && Math.abs(newestDelta) >= 0.5) {
            this.syncScrollLastActiveAt = Date.now();
            const d = Math.round(newestDelta * 100) / 100;
            await Promise.all(
              ids.map(async (targetId) => {
                if (targetId === newestId) return;
                const tv = this.viewPool.get(targetId);
                if (!tv || tv.webContents.isDestroyed()) return;
                try {
                  await tv.webContents.executeJavaScript(
                    `window.__faSyncScroll && window.__faSyncScroll.addDelta && window.__faSyncScroll.addDelta(${d})`,
                    false
                  );
                } catch {
                  // ignore
                }
              })
            );
          }
        } finally {
          this.syncScrollBusy = false;
          scheduleNext();
        }
      };
      tick();
      this.showToast('Sync Scroll ON — 1:1 pixel-matched smooth scrolling across panes.', 'info');
    } else {
      for (const inst of this.data.instances) {
        const v = this.viewPool.get(inst.id);
        if (v && !v.webContents.isDestroyed()) {
          v.webContents.executeJavaScript(SYNC_SCROLL_CLEANUP_JS, false).catch(() => {});
        }
      }
      this.showToast('Sync Scroll OFF.', 'info');
    }
    this.pushState();
  }

  private toggleMiniMode(force?: boolean): void {
    if (this.win.isDestroyed()) return;
    const next = force !== undefined ? force : !this.miniMode;
    if (next === this.miniMode) return;
    const primary = screen.getPrimaryDisplay().workArea;

    if (next) {
      const wasMax = this.win.isMaximized();
      this.preMiniMaximized = wasMax;
      this.preMiniBounds = wasMax ? this.win.getNormalBounds() : this.win.getBounds();
      if (wasMax) this.win.unmaximize();
      this.preMiniTabCollapsed = this.tabBarCollapsed;
      this.miniMode = true;
      this.tabBarCollapsed = true;
      this.win.setMinimumSize(360, 400);
      this.win.setAlwaysOnTop(true, 'floating');
      const w = Math.min(440, primary.width - 24);
      const h = Math.min(640, primary.height - 40);
      this.win.setBounds({
        x: primary.x + primary.width - w - 18,
        y: primary.y + Math.max(24, Math.round((primary.height - h) / 2)),
        width: w,
        height: h,
      });
      this.showToast('Pinned on top', 'info');
    } else {
      const restoreMax = this.preMiniMaximized;
      const restoreBounds = this.preMiniBounds;
      this.miniMode = false;
      this.preMiniMaximized = false;
      this.tabBarCollapsed = this.preMiniTabCollapsed;
      this.win.setAlwaysOnTop(false);
      const minW = Math.max(480, Math.min(CHROME.MIN_WINDOW_W, primary.width));
      const minH = Math.max(360, Math.min(CHROME.MIN_WINDOW_H, primary.height));
      this.win.setMinimumSize(minW, minH);
      if (restoreBounds) {
        this.win.setBounds(this.clampBoundsToWorkArea(restoreBounds));
      }
      if (restoreMax) {
        this.win.maximize();
      }
      this.preMiniBounds = null;
    }
    this.scheduleBoundsSync(true);
    this.pushState();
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
      separateAccount?: boolean;
      assignWorkspaceSlot?: { workspaceId: string; slotIndex: number };
      url?: string;
      name?: string;
    }
  ): string {
    const safeOpts = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : undefined;
    const isSeparate = Boolean(safeOpts?.separateAccount || safeOpts?.accountLabel);
    const label =
      typeof safeOpts?.accountLabel === 'string' && safeOpts.accountLabel.trim()
        ? safeOpts.accountLabel.trim()
        : isSeparate
          ? `Account ${Date.now().toString().slice(-3)}`
          : undefined;
    const inst = this.createInstanceRecord(providerId, {
      accountLabel: label,
      url: typeof safeOpts?.url === 'string' ? safeOpts.url : undefined,
      name: typeof safeOpts?.name === 'string' ? safeOpts.name : undefined,
      separateAccount: isSeparate,
    });

    if (safeOpts?.assignWorkspaceSlot) {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab =>
          t.id === safeOpts.assignWorkspaceSlot!.workspaceId && t.kind === 'workspace'
      );
      const slotIdx = safeOpts.assignWorkspaceSlot.slotIndex;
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
    const tab = this.data.topTabs[idx];
    if (tab.kind === 'workspace' && this.data.settings.confirmCloseWorkspace) {
      dialog
        .showMessageBox(this.win, {
          type: 'question',
          buttons: ['Close Workspace', 'Cancel'],
          defaultId: 1,
          cancelId: 1,
          title: 'Close Workspace?',
          message: `Close split workspace "${tab.name}"?`,
        })
        .then((res) => {
          if (res.response === 0) this.performCloseTopTab(tabId);
        })
        .catch(() => {});
      return;
    }
    this.performCloseTopTab(tabId);
  }

  private performCloseTopTab(tabId: string): void {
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
            const z = preset.zoomFactors?.[String(i)];
            if (typeof z === 'number' && z >= 0.5 && z <= 2) existing.zoomFactor = z;
            slots.push(existing.id);
          } else {
            const created = this.createInstanceRecord(pid);
            const z = preset.zoomFactors?.[String(i)];
            if (typeof z === 'number' && z >= 0.5 && z <= 2) created.zoomFactor = z;
            slots.push(created.id);
          }
        }
        if (preset.pinnedPrompt) {
          clipboard.writeText(preset.pinnedPrompt);
          this.showToast(`Loaded "${preset.name}" — pinned prompt copied to clipboard!`, 'success');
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
    if (!payload || typeof payload !== 'object' || Array.isArray(payload) || typeof payload.mode !== 'string') {
      return;
    }
    if (payload.mode === 'none') {
      this.closeOverlay();
      return;
    }
    this.overlay = payload;
    this.syncShellAndViews();
    this.pushState();
    if (this.shellView && !this.shellView.webContents.isDestroyed()) {
      this.shellView.webContents.focus();
    }
  }

  private closeOverlay(): void {
    if (this.overlay.mode === 'snip') {
      this.snip.clear();
    }
    this.overlay = { mode: 'none' };
    this.syncShellAndViews();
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

    this.activeDrag = { workspaceId: active.id, dividerId };
    this.usingPointerDrag = false;
    this.overlay = { mode: 'drag-shield', cursor };
    this.win.contentView.addChildView(this.shellView);
    if (!this.shellView.webContents.isDestroyed()) {
      this.shellView.webContents.send('state:changed', this.getState(false));
      this.shellView.webContents.focus();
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
      } else if (process.platform === 'linux' || process.platform === 'win32') {
        snipWin.setBounds(b);
        snipSettleTimers.push(setTimeout(() => {
          if (!snipWin.isDestroyed()) snipWin.setBounds(b);
        }, 60));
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

  private getVaultDir(): string {
    const dir = path.join(app.getPath('userData'), 'file-vault');
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  private ingestVaultPaths(rawPaths: string[]): number {
    const dir = this.getVaultDir();
    let count = 0;
    for (const srcPath of rawPaths) {
      try {
        if (!srcPath || !fs.existsSync(srcPath)) continue;
        const stat = fs.statSync(srcPath);
        if (!stat.isFile()) continue;
        const originalName = path.basename(srcPath);
        const ext = path.extname(originalName).toLowerCase();
        const id = makeId('file');
        const safeBase = originalName.replace(/[^A-Za-z0-9._-]/g, '_').slice(0, 80);
        const storedName = `${id}-${safeBase}`;
        const destPath = path.join(dir, storedName);
        fs.copyFileSync(srcPath, destPath);
        const item: VaultFileItem = {
          id,
          originalName,
          storedName,
          filePath: destPath,
          ext,
          sizeBytes: stat.size,
          category: classifyVaultCategory(ext),
          createdAt: Date.now(),
        };
        this.data.vaultFiles.unshift(item);
        count++;
      } catch {
        // skip unreadable/locked file
      }
    }
    if (count > 0) {
      this.pushState();
      this.schedulePersist();
    }
    return count;
  }

  private copyFileRefToClipboard(filePath: string): Promise<boolean> {
    return new Promise((resolve) => {
      if (process.platform === 'win32') {
        execFile(
          'powershell.exe',
          ['-NoProfile', '-NonInteractive', '-Command', 'Set-Clipboard -LiteralPath $env:FA_VAULT_FILE'],
          { env: { ...process.env, FA_VAULT_FILE: filePath }, timeout: 5000 },
          (err) => resolve(!err)
        );
        return;
      }
      try {
        const uri = pathToFileURL(filePath).href;
        clipboard.writeBuffer('text/uri-list', Buffer.from(`${uri}\r\n`, 'utf-8'));
        resolve(true);
      } catch {
        resolve(false);
      }
    });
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
      // Scope looksFull / manualMaximized strictly to Crostini/Sommelier; on Windows trust native isMaximized()!
      const useCrostiniFallback = this.isCrostini && !this.isWayland;
      const looksFull = useCrostiniFallback && cur.width >= wa.width - 20 && cur.height >= wa.height - 20;

      if (this.win.isMaximized() || (useCrostiniFallback && (this.manualMaximized || looksFull))) {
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
        this.manualMaximized = useCrostiniFallback;
        this.isMaximized = true;
        this.win.maximize();
        if (useCrostiniFallback) {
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
    ipcMain.handle('tab:createAi', (_e, providerId: string, opts) => {
      if (typeof providerId !== 'string' || !providerId.trim()) return null;
      const safeOpts =
        opts && typeof opts === 'object' && !Array.isArray(opts)
          ? opts
          : opts === true
            ? { separateAccount: true }
            : undefined;
      return this.createAiTab(providerId, safeOpts);
    });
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

    ipcMain.handle('preset:save', (_e, wsId: string, name: string, pinnedPrompt?: string) => {
      const ws = this.data.topTabs.find(
        (t): t is WorkspaceTopTab => t.id === wsId && t.kind === 'workspace'
      );
      if (!ws) return;
      const zoomFactors: Record<string, number> = {};
      ws.slotInstanceIds.forEach((id, idx) => {
        const inst = this.findInstance(id);
        if (inst && inst.zoomFactor && inst.zoomFactor !== 1) {
          zoomFactors[String(idx)] = inst.zoomFactor;
        }
      });
      const preset: SavedWorkspacePreset = {
        id: makeId('preset'),
        name: name.trim().slice(0, 40) || ws.name,
        layout: ws.layout,
        providerIds: ws.slotInstanceIds.map((id) => this.findInstance(id)?.providerId || null),
        ratios: structuredClone(ws.ratios),
        zoomFactors: Object.keys(zoomFactors).length ? zoomFactors : undefined,
        pinnedPrompt: pinnedPrompt?.trim() || undefined,
      };
      this.data.presets.push(preset);
      this.showToast(`Saved profile "${preset.name}"`, 'success');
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
      const shielded = new Set(this.data.settings.neverHibernateProviderIds || []);
      let count = 0;
      for (const inst of this.data.instances) {
        if (!visible.has(inst.id) && !shielded.has(inst.providerId) && !inst.hibernated) {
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
      if (!Array.isArray(ids)) return;
      this.broadcastTargets = ids.filter((id) => typeof id === 'string');
      this.pushState();
    });
    ipcMain.handle('prompt:copy', (_e, text: string) => {
      if (typeof text !== 'string') return;
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      this.showToast('Prompt copied to clipboard.', 'success');
    });
    ipcMain.handle('prompt:pasteActive', async (_e, text: string) => {
      if (typeof text !== 'string') return;
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      this.closeOverlay();
      if (this.focusedInstanceId) {
        const v = this.viewPool.get(this.focusedInstanceId);
        if (v && !v.webContents.isDestroyed()) {
          let hasComposer = false;
          try {
            hasComposer = Boolean(await v.webContents.executeJavaScript(FOCUS_COMPOSER_JS, false));
          } catch {
            hasComposer = false;
          }
          if (hasComposer && !this.win.isDestroyed() && !v.webContents.isDestroyed()) {
            v.webContents.focus();
            setTimeout(() => {
              if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) v.webContents.paste();
            }, 40);
            return;
          }
        }
      }
      this.showToast('Prompt copied — click a message box and press Ctrl+V.', 'info');
    });
    ipcMain.handle('prompt:broadcastPaste', async (_e, text: string, targetIds: string[], autoSend?: boolean) => {
      if (typeof text !== 'string' || !Array.isArray(targetIds)) {
        return { pastedCount: 0, skippedCount: 0 };
      }
      clipboard.writeText(text);
      this.recordRecentPrompt(text);
      const shouldSend = autoSend ?? Boolean(this.data.settings.broadcastAutoSend);
      const visible = this.getVisibleInstanceIds();
      const eligible = targetIds.filter((id) => {
        if (typeof id !== 'string' || !visible.has(id)) return false;
        const inst = this.findInstance(id);
        return Boolean(inst && !inst.hibernated);
      });
      let pastedCount = 0;
      let skippedCount = 0;
      for (const id of eligible) {
        if (this.win.isDestroyed()) break;
        const v = this.viewPool.get(id);
        if (!v || v.webContents.isDestroyed()) {
          skippedCount++;
          continue;
        }
        let hasComposer = false;
        try {
          hasComposer = Boolean(await v.webContents.executeJavaScript(FOCUS_COMPOSER_JS, false));
        } catch {
          hasComposer = false;
        }
        if (!hasComposer) {
          skippedCount++;
          continue;
        }
        v.webContents.focus();
        await new Promise((r) => setTimeout(r, 70));
        if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
          v.webContents.paste();
          pastedCount++;
          if (shouldSend) {
            await new Promise((r) => setTimeout(r, 85));
            if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
              v.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Return' });
              v.webContents.sendInputEvent({ type: 'char', keyCode: '\r' });
              v.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Return' });
            }
          }
        }
        await new Promise((r) => setTimeout(r, 50));
      }
      if (pastedCount === 0) {
        this.showToast(
          skippedCount > 0
            ? `Copied prompt! No message box found in ${skippedCount} selected pane${skippedCount === 1 ? '' : 's'}.`
            : 'Copied prompt! Select at least one active pane to broadcast.',
          'warning'
        );
      } else {
        const skipNote = skippedCount > 0 ? ` (${skippedCount} skipped — no prompt box)` : '';
        this.showToast(
          shouldSend
            ? `Pasted & sent to ${pastedCount} pane${pastedCount === 1 ? '' : 's'}${skipNote}.`
            : `Copied & pasted into ${pastedCount} pane${pastedCount === 1 ? '' : 's'}${skipNote}.`,
          'success'
        );
      }
      return { pastedCount, skippedCount };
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

    // File Container / Document Vault
    ipcMain.handle('vault:upload', async () => {
      const res = await dialog.showOpenDialog(this.win, {
        title: 'Upload Files to For All File Container',
        properties: ['openFile', 'multiSelections'],
      });
      if (res.canceled || !res.filePaths.length) return { ok: false, count: 0 };
      const count = this.ingestVaultPaths(res.filePaths);
      if (count > 0) {
        this.showToast(`Added ${count} file${count === 1 ? '' : 's'} to File Container.`, 'success');
      } else {
        this.showToast('Could not copy selected file(s).', 'warning');
      }
      return { ok: count > 0, count };
    });
    ipcMain.handle('vault:addPaths', (_e, paths: string[]) => {
      if (!Array.isArray(paths)) return { ok: false, count: 0 };
      const count = this.ingestVaultPaths(paths.filter((p) => typeof p === 'string'));
      if (count > 0) {
        this.showToast(`Copied ${count} dropped file${count === 1 ? '' : 's'} into File Container.`, 'success');
      }
      return { ok: count > 0, count };
    });
    ipcMain.handle('vault:updateTags', (_e, id: string, tags: unknown) => {
      if (typeof id !== 'string' || (typeof tags !== 'string' && !Array.isArray(tags))) return;
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (!item) return;
      const raw = typeof tags === 'string' ? tags : tags.filter((x): x is string => typeof x === 'string').join(', ');
      item.tags = raw.trim().slice(0, 160) || undefined;
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('vault:paste', async (_e, id: string, mode: 'file' | 'text', targetProviderId?: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (!item || !fs.existsSync(item.filePath)) {
        this.data.vaultFiles = this.data.vaultFiles.filter((f) => f.id !== id);
        this.pushState();
        this.schedulePersist();
        this.showToast('File no longer exists in vault folder.', 'warning');
        return { ok: false };
      }

      if (mode === 'text') {
        if (!VAULT_TEXT_READ_EXTS.has(item.ext.toLowerCase()) || item.sizeBytes > 2 * 1024 * 1024) {
          this.showToast('Text paste supports text/code files up to 2 MB. Use Paste File instead.', 'warning');
          return { ok: false };
        }
        const content = fs.readFileSync(item.filePath, 'utf-8');
        const lang = item.ext.replace(/^\./, '') || '';
        const formatted = `File: ${item.originalName}\n\`\`\`${lang}\n${content}\n\`\`\``;
        clipboard.writeText(formatted);
        this.recordRecentPrompt(formatted);
      } else if (item.category === 'image') {
        const img = nativeImage.createFromPath(item.filePath);
        if (img.isEmpty()) {
          this.showToast('Could not read image file.', 'warning');
          return { ok: false };
        }
        clipboard.writeImage(img);
      } else {
        const ok = await this.copyFileRefToClipboard(item.filePath);
        if (!ok) {
          clipboard.writeText(item.filePath);
          this.showToast('Copied file path (drag from Reveal Folder if the site rejects paste).', 'warning');
          return { ok: false };
        }
      }

      this.closeOverlay();

      if (targetProviderId === 'gemini') {
        this.showToast(
          `Copied "${item.originalName}"! Open Gemini in Chrome and press Ctrl+V.`,
          'warning',
          'Open in Chrome',
          'https://gemini.google.com/app'
        );
        return { ok: true };
      }

      let dest =
        targetProviderId && targetProviderId !== 'active'
          ? this.data.instances.find((i) => i.providerId === targetProviderId)
          : this.findInstance(this.focusedInstanceId);
      let needsLoad = false;
      if (targetProviderId && targetProviderId !== 'active' && !dest) {
        dest = this.findInstance(this.createAiTab(targetProviderId));
        needsLoad = true;
      } else if (dest && targetProviderId && targetProviderId !== 'active') {
        if (dest.hibernated) needsLoad = true;
        dest.hibernated = false;
        if (!this.getVisibleInstanceIds().has(dest.id)) {
          this.promoteInstanceToSingle(dest.id);
        } else {
          this.focusedInstanceId = dest.id;
          this.syncShellAndViews();
          this.pushState();
        }
      }

      if (dest && !needsLoad) {
        const v = this.viewPool.get(dest.id);
        if (v && !v.webContents.isDestroyed()) {
          setTimeout(() => {
            if (!this.win.isDestroyed() && !v.webContents.isDestroyed()) {
              v.webContents.focus();
              v.webContents.paste();
            }
          }, process.platform === 'linux' ? 140 : 75);
          this.showToast(`Pasted "${item.originalName}" into ${dest.name}.`, 'success');
          return { ok: true };
        }
      }
      this.showToast(`Copied "${item.originalName}" — press Ctrl+V in your AI chat.`, 'success');
      return { ok: true };
    });
    ipcMain.handle('vault:reveal', (_e, id: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (item && fs.existsSync(item.filePath)) {
        shell.showItemInFolder(item.filePath);
      }
    });
    ipcMain.handle('vault:copyPath', (_e, id: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (item) {
        clipboard.writeText(item.filePath);
        this.showToast(`Copied path for "${item.originalName}".`, 'success');
      }
    });
    ipcMain.handle('vault:openFolder', () => {
      shell.openPath(this.getVaultDir()).catch(() => {});
    });
    ipcMain.handle('vault:openExternal', (_e, id: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (item && fs.existsSync(item.filePath)) {
        shell.openPath(item.filePath).catch(() => {});
      }
    });
    ipcMain.handle('vault:readPreview', async (_e, id: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (!item || !fs.existsSync(item.filePath)) return null;
      const ext = item.ext.toLowerCase();
      try {
        if (item.category === 'image') {
          if (item.sizeBytes > 10 * 1024 * 1024) return { kind: 'binary' };
          const mimeMap: Record<string, string> = {
            '.png': 'image/png',
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.webp': 'image/webp',
            '.gif': 'image/gif',
            '.bmp': 'image/bmp',
            '.ico': 'image/x-icon',
          };
          const mime = mimeMap[ext] || 'image/png';
          const buf = await fs.promises.readFile(item.filePath);
          return { kind: 'image', dataUrl: `data:${mime};base64,${buf.toString('base64')}`, mime };
        }
        if (ext === '.pdf') {
          return { kind: 'pdf', fileUrl: pathToFileURL(item.filePath).href, mime: 'application/pdf' };
        }
        if (VAULT_TEXT_READ_EXTS.has(ext)) {
          const maxBytes = 256 * 1024;
          const fh = await fs.promises.open(item.filePath, 'r');
          try {
            const readLen = Math.min(item.sizeBytes, maxBytes);
            const buf = Buffer.alloc(readLen);
            await fh.read(buf, 0, readLen, 0);
            return {
              kind: 'text',
              text: buf.toString('utf-8'),
              truncated: item.sizeBytes > maxBytes,
            };
          } finally {
            await fh.close();
          }
        }
        return { kind: 'binary' };
      } catch {
        return { kind: 'binary' };
      }
    });
    ipcMain.handle('vault:delete', (_e, id: string) => {
      const item = this.data.vaultFiles.find((f) => f.id === id);
      if (item?.filePath && fs.existsSync(item.filePath)) {
        try { fs.unlinkSync(item.filePath); } catch { /* ignore */ }
      }
      this.data.vaultFiles = this.data.vaultFiles.filter((f) => f.id !== id);
      this.pushState();
      this.schedulePersist();
    });

    // Cross-AI Scratchpad / Answer Collector
    ipcMain.handle('scratchpad:add', (_e, card: Omit<ScratchpadCard, 'id' | 'createdAt'>) => {
      if (!card || typeof card !== 'object' || Array.isArray(card)) return;
      const content = typeof card.content === 'string' ? card.content : '';
      if (!content.trim()) return;
      this.data.scratchpadCards.unshift({
        id: makeId('card'),
        title: typeof card.title === 'string' && card.title.trim() ? card.title.trim() : content.trim().slice(0, 40),
        sourceAi: typeof card.sourceAi === 'string' && card.sourceAi.trim() ? card.sourceAi.trim() : 'Note',
        accent: typeof card.accent === 'string' && card.accent.trim() ? card.accent.trim() : '#f3ad90',
        content,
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

    ipcMain.handle('scratchpad:exportMarkdown', async () => {
      const stamp = new Date().toISOString().slice(0, 10);
      const res = await dialog.showSaveDialog(this.win, {
        title: 'Export Scratchpad as Markdown',
        defaultPath: `for-all-scratchpad-${stamp}.md`,
        filters: [{ name: 'Markdown', extensions: ['md'] }],
      });
      if (res.canceled || !res.filePath) return { ok: false };
      const lines: string[] = [
        `# For All — Cross-AI Scratchpad (${new Date().toLocaleString()})`,
        '',
      ];
      if (this.data.scratchpadCards.length > 0) {
        lines.push('## Pinned AI Excerpts', '');
        for (const c of this.data.scratchpadCards) {
          lines.push(
            `### ${c.title} (${c.sourceAi} · ${new Date(c.createdAt).toLocaleString()})`,
            '',
            c.content,
            '',
            '---',
            ''
          );
        }
      }
      if (this.data.scratchpadNotes.trim()) {
        lines.push('## Notes', '', this.data.scratchpadNotes.trim(), '');
      }
      try {
        fs.writeFileSync(res.filePath, lines.join('\n'), 'utf-8');
        this.showToast('Exported Scratchpad to Markdown.', 'success');
        return { ok: true, path: res.filePath };
      } catch {
        this.showToast('Could not export Markdown file.', 'warning');
        return { ok: false };
      }
    });

    ipcMain.handle('workspace:toggleSyncScroll', (_e, active?: boolean) =>
      this.toggleSyncScroll(active)
    );
    ipcMain.handle('window:toggleMiniMode', (_e, enabled?: boolean) =>
      this.toggleMiniMode(enabled)
    );
    ipcMain.handle('instance:toggleDarkCss', async (_e, instanceId: string) => {
      const inst = this.findInstance(instanceId);
      if (!inst) return;
      inst.darkCss = !inst.darkCss;
      await this.viewPool.applyDarkCss(instanceId, Boolean(inst.darkCss));
      this.showToast(
        inst.darkCss ? `Enabled Dark CSS for ${inst.name}.` : `Disabled Dark CSS for ${inst.name}.`,
        'info'
      );
      this.pushState();
      this.schedulePersist();
    });
    ipcMain.handle('backup:runNow', () => {
      const out = this.store.runBackup(this.data, true);
      if (out.ok) {
        this.showToast('Local backup saved.', 'success');
        this.pushState();
      } else {
        this.showToast('Backup failed (check disk permissions).', 'warning');
      }
      return out;
    });
    ipcMain.handle('backup:openFolder', () => {
      const dir = this.store.getBackupDir();
      fs.mkdirSync(dir, { recursive: true });
      shell.openPath(dir).catch(() => {});
    });

    ipcMain.handle('update:check', async (_e, repoOverride?: string) => {
      const repo =
        typeof repoOverride === 'string' && repoOverride.trim()
          ? repoOverride.trim()
          : this.data.settings.updateRepo;
      return this.updater.check(repo, false);
    });
    ipcMain.handle('update:download', async () => {
      const res = await this.updater.download();
      if (res.status === 'ready') {
        this.showToast(
          `Update v${res.latestVersion || ''} downloaded & ready to install.`,
          'success',
          'Open Updates',
          'internal:updates'
        );
      } else if (res.status === 'error' && res.error) {
        this.showToast(`Update download failed: ${res.error}`, 'warning');
      }
      return res;
    });
    ipcMain.handle('update:install', async () => {
      this.store.saveNow(this.data);
      const out = await this.updater.installAndRestart(() => {
        this.isQuitting = true;
        app.quit();
      });
      this.showToast(out.message, out.ok ? 'success' : 'warning');
      return out;
    });
    ipcMain.handle('update:openRelease', () => {
      this.updater.openReleasePage();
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
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return;
      const next: AppSettings = {
        ...this.data.settings,
        ...patch,
        hotkeys: patch.hotkeys && typeof patch.hotkeys === 'object'
          ? { ...this.data.settings.hotkeys, ...patch.hotkeys }
          : this.data.settings.hotkeys,
      };
      if (patch.animationsMode === 'on' || patch.animationsMode === 'system' || patch.animationsMode === 'off') {
        next.animations = patch.animationsMode !== 'off';
      } else if (typeof patch.animations === 'boolean') {
        next.animationsMode = patch.animations ? 'on' : 'off';
      }
      // Low-end PC optimization mode automatically disables animations & trims idle memory
      const turningLowEndOn = patch.lowEndMode === true && !this.data.settings.lowEndMode;
      if (typeof next.hibernateAfterMinutes !== 'number' || !Number.isFinite(next.hibernateAfterMinutes) || next.hibernateAfterMinutes < 0) {
        next.hibernateAfterMinutes = 30;
      }
      if (turningLowEndOn) {
        next.animations = false;
        next.animationsMode = 'off';
        if (!next.hibernateAfterMinutes || next.hibernateAfterMinutes > 3) {
          next.hibernateAfterMinutes = 3;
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
