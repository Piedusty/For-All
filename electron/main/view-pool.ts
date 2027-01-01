import { BaseWindow, clipboard, Menu, shell, WebContentsView } from 'electron';
import { AiInstance, Rect } from '../../shared/types';
import { openUrlInChromeApp, SessionRegistry } from './session-registry';

export interface ViewPoolCallbacks {
  onInstanceUpdated: (instanceId: string, patch: Partial<AiInstance>) => void;
  onInstanceFocused: (instanceId: string) => void;
  onOpenExternalLinkInTab: (url: string) => void;
  onGoogleBlocked: (instanceId: string, url: string) => void;
  onZoomStep: (instanceId: string, direction: 'in' | 'out') => void;
  onSendSelection: (instanceId: string, text: string, target: string) => void;
  onBeforeInputEvent: (input: Electron.Input, event: Electron.Event) => void;
  getOpenExternalInTab: () => boolean;
}

/* Invert a white root canvas + light scrollbar -> #141414 dark canvas + dark scrollbar + crisp light text
 * (previously background:#111111 / color-scheme:dark got inverted into light gray + bright white scrollbar!). */
const DARK_CSS_CONTENT = `
  :root, html { color-scheme: light !important; background: #ffffff !important; filter: invert(0.92) hue-rotate(180deg) !important; min-height: 100%; }
  body { background: #ffffff !important; color: #111111 !important; }
  img, video, picture, canvas, iframe, [style*="background-image"] { filter: invert(1) hue-rotate(180deg) !important; }
`;

export async function purgeWebContentsMemory(wc: Electron.WebContents): Promise<boolean> {
  if (!wc || wc.isDestroyed() || wc.isDevToolsOpened()) return false;
  let attachedHere = false;
  try {
    if (!wc.debugger.isAttached()) {
      wc.debugger.attach('1.3');
      attachedHere = true;
    } else {
      return false;
    }
    // Note: avoid Memory.forciblyPurgeJavaScriptMemory — it SIGSEGVs (exit 139) in Electron 43
    // when called during an in-flight IPC/JS promise. HeapProfiler.collectGarbage + critical
    // memory pressure reclaims the same V8/Blink memory safely across repeated calls.
    await wc.debugger.sendCommand('HeapProfiler.collectGarbage');
    await wc.debugger.sendCommand('Memory.simulatePressureNotification', { level: 'critical' });
    return true;
  } catch {
    return false;
  } finally {
    if (attachedHere && !wc.isDestroyed()) {
      try {
        wc.debugger.detach();
      } catch {
        // ignore detach errors on torn-down views
      }
    }
  }
}

export class ViewPool {
  private views = new Map<string, WebContentsView>();
  private lastBounds = new WeakMap<WebContentsView, Rect>();
  private darkCssKeys = new Map<string, string>();
  private win: BaseWindow;
  private sessions: SessionRegistry;
  private callbacks: ViewPoolCallbacks;

  constructor(win: BaseWindow, sessions: SessionRegistry, callbacks: ViewPoolCallbacks) {
    this.win = win;
    this.sessions = sessions;
    this.callbacks = callbacks;
  }

  has(instanceId: string): boolean {
    const v = this.views.get(instanceId);
    return Boolean(v && !v.webContents.isDestroyed());
  }

  get(instanceId: string): WebContentsView | undefined {
    const v = this.views.get(instanceId);
    if (!v || v.webContents.isDestroyed()) {
      this.views.delete(instanceId);
      return undefined;
    }
    return v;
  }

  setViewBounds(instanceId: string, rect: Rect): void {
    const view = this.get(instanceId);
    if (!view) return;
    const nextRect: Rect = {
      x: Math.round(rect.x),
      y: Math.round(rect.y),
      width: Math.max(40, Math.round(rect.width)),
      height: Math.max(40, Math.round(rect.height)),
    };
    const prev = this.lastBounds.get(view);
    if (
      !prev ||
      prev.x !== nextRect.x ||
      prev.y !== nextRect.y ||
      prev.width !== nextRect.width ||
      prev.height !== nextRect.height
    ) {
      view.setBounds(nextRect);
      this.lastBounds.set(view, nextRect);
    }
  }

  getActivePids(): Array<{ instanceId: string; pid: number }> {
    const out: Array<{ instanceId: string; pid: number }> = [];
    for (const [instanceId, view] of this.views.entries()) {
      if (!view.webContents.isDestroyed()) {
        out.push({ instanceId, pid: view.webContents.getOSProcessId() });
      }
    }
    return out;
  }

  ensureView(inst: AiInstance): WebContentsView {
    const existing = this.get(inst.id);
    if (existing) return existing;

    this.sessions.ensureSession(inst.partition);

    // Zero preload script, fully sandboxed, independent persistent partition!
    const view = new WebContentsView({
      webPreferences: {
        partition: inst.partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        backgroundThrottling: true,
        spellcheck: true,
      },
    });

    view.setBackgroundColor('#161414');
    const wc = view.webContents;
    wc.setMaxListeners(24);
    wc.setZoomFactor(inst.zoomFactor || 1);
    wc.setAudioMuted(Boolean(inst.muted));

    const emitNavState = () => {
      if (wc.isDestroyed()) return;
      this.callbacks.onInstanceUpdated(inst.id, {
        canGoBack: wc.navigationHistory.canGoBack(),
        canGoForward: wc.navigationHistory.canGoForward(),
        url: wc.getURL() || inst.url,
      });
    };

    wc.on('did-start-loading', () => {
      this.callbacks.onInstanceUpdated(inst.id, { isLoading: true });
    });

    wc.on('did-stop-loading', () => {
      this.callbacks.onInstanceUpdated(inst.id, { isLoading: false });
      emitNavState();
    });

    // Re-apply persisted zoom & optional Dark CSS after navigation finishes
    wc.on('did-finish-load', () => {
      if (wc.isDestroyed()) return;
      const target = inst.zoomFactor || 1;
      if (Math.abs(wc.getZoomFactor() - target) > 0.01) {
        wc.setZoomFactor(target);
      }
      if (inst.darkCss) {
        this.applyDarkCss(inst.id, true);
      }
    });

    wc.on('did-navigate', (_e, url) => {
      // Old insertedCSS keys are invalidated after a full top-level navigation
      this.darkCssKeys.delete(inst.id);
      emitNavState();
      if (this.sessions.isGoogleAccountsUrl(url)) {
        this.callbacks.onGoogleBlocked(inst.id, url);
      }
    });

    wc.on('did-navigate-in-page', () => {
      emitNavState();
    });

    wc.on('page-title-updated', (_e, title) => {
      if (!title) return;
      this.callbacks.onInstanceUpdated(inst.id, { lastTitle: title.slice(0, 120) });
      if (/couldn't sign you in|browser or app may not be secure/i.test(title)) {
        this.callbacks.onGoogleBlocked(inst.id, wc.getURL() || inst.url);
      }
    });

    wc.on('page-favicon-updated', (_e, favicons) => {
      const safe = favicons?.find((u) => /^(https?:\/\/|data:image\/)/i.test(u));
      if (safe) {
        this.callbacks.onInstanceUpdated(inst.id, { faviconUrl: safe });
      }
    });

    wc.on('media-started-playing', () => {
      this.callbacks.onInstanceUpdated(inst.id, { audioPlaying: true });
    });

    wc.on('media-paused', () => {
      this.callbacks.onInstanceUpdated(inst.id, { audioPlaying: false });
    });

    wc.on('focus', () => {
      this.callbacks.onInstanceFocused(inst.id);
    });

    wc.on('before-input-event', (event, input) => {
      this.callbacks.onBeforeInputEvent(input, event);
    });

    // Browser-style Ctrl/Cmd + Scroll Wheel zoom (works in single-tab & split modes).
    // In Electron 43, Chromium emits `zoom-changed` twice within ~1ms per discrete wheel notch;
    // preventDefault() keeps Chromium synced with inst.zoomFactor and the 45ms guard avoids double-stepping.
    let lastWheelZoomAt = 0;
    let lastWheelZoomDir: 'in' | 'out' | '' = '';

    wc.on('zoom-changed', (event, zoomDirection) => {
      event.preventDefault();
      const now = Date.now();
      if (zoomDirection === lastWheelZoomDir && now - lastWheelZoomAt < 45) return;
      lastWheelZoomAt = now;
      lastWheelZoomDir = zoomDirection;
      this.callbacks.onZoomStep(inst.id, zoomDirection);
    });

    // Keep navigation inside the app; handle auth popups safely in shared partition
    wc.setWindowOpenHandler(({ url }) => {
      const currentUrl = wc.getURL() || inst.url;
      if (this.sessions.isGoogleAccountsUrl(url)) {
        this.callbacks.onGoogleBlocked(inst.id, inst.url);
        return { action: 'deny' };
      }
      if (url === 'about:blank' || !url) {
        // Some email/Microsoft/Apple SSO flows open a blank window first, then navigate it
        return {
          action: 'allow',
          overrideBrowserWindowOptions: {
            parent: this.win,
            width: 520,
            height: 680,
            minWidth: 380,
            minHeight: 460,
            autoHideMenuBar: true,
            backgroundColor: '#18181b',
            webPreferences: {
              partition: inst.partition,
              contextIsolation: true,
              nodeIntegration: false,
              sandbox: true,
            },
          },
        };
      }
      if (this.sessions.isAuthOrSameOriginPopup(url, currentUrl)) {
        this.sessions.openControlledAuthWindow(
          this.win,
          inst.partition,
          url,
          `${inst.name} Sign In`,
          (blockedUrl) => this.callbacks.onGoogleBlocked(inst.id, blockedUrl || inst.url)
        );
        return { action: 'deny' };
      }
      if (url.startsWith('https://') || url.startsWith('http://')) {
        if (this.callbacks.getOpenExternalInTab()) {
          this.callbacks.onOpenExternalLinkInTab(url);
        } else {
          shell.openExternal(url).catch(() => {});
        }
      }
      return { action: 'deny' };
    });

    // Guard blank auth popups so Google OAuth shows the honest floating notice instead of a blocked error screen
    wc.on('did-create-window', (childWin) => {
      if (process.platform === 'linux' && !childWin.isDestroyed()) {
        childWin.removeMenu();
      }
      const checkGoogle = (e: Electron.Event, navUrl: string) => {
        if (this.sessions.isGoogleAccountsUrl(navUrl)) {
          e.preventDefault();
          if (!childWin.isDestroyed()) childWin.close();
          this.callbacks.onGoogleBlocked(inst.id, inst.url);
        }
      };
      childWin.webContents.on('will-navigate', checkGoogle);
      childWin.webContents.on('will-redirect', checkGoogle);
      childWin.webContents.setWindowOpenHandler(({ url: nested }) => {
        if (this.sessions.isGoogleAccountsUrl(nested)) {
          if (!childWin.isDestroyed()) childWin.close();
          this.callbacks.onGoogleBlocked(inst.id, inst.url);
          return { action: 'deny' };
        }
        if (/^https?:\/\//i.test(nested) && !childWin.isDestroyed()) {
          childWin.webContents.loadURL(nested).catch(() => {});
        }
        return { action: 'deny' };
      });
    });

    // Native right-click menu
    wc.on('context-menu', (_e, params) => {
      const template: Electron.MenuItemConstructorOptions[] = [];
      if (params.linkURL && /^https?:\/\//i.test(params.linkURL)) {
        template.push(
          {
            label: 'Open Link in New Internal Tab',
            click: () => this.callbacks.onOpenExternalLinkInTab(params.linkURL),
          },
          {
            label: 'Open Link in Default Browser',
            click: () => {
              shell.openExternal(params.linkURL).catch(() => {});
            },
          },
          {
            label: 'Copy Link Address',
            click: () => clipboard.writeText(params.linkURL),
          },
          { type: 'separator' }
        );
      }
      if (params.isEditable) {
        template.push(
          { role: 'undo' },
          { role: 'redo' },
          { type: 'separator' },
          { role: 'cut' },
          { role: 'copy' },
          { role: 'paste' },
          { role: 'selectAll' },
          { type: 'separator' }
        );
      } else if (params.selectionText) {
        template.push({ role: 'copy' });
      }
      if (params.selectionText && params.selectionText.trim()) {
        const selText = params.selectionText.trim();
        const sendTargets: Array<[string, string]> = [
          ['Cross-AI Scratchpad', 'scratchpad'],
          ['Prompt Optimizer', 'optimizer'],
          ['ChatGPT', 'chatgpt'],
          ['Claude', 'claude'],
          ['DeepSeek', 'deepseek'],
          ['Perplexity', 'perplexity'],
          ['Duck.ai', 'duckai'],
          ['Grok', 'grok'],
          ['Codex', 'codex'],
        ];
        template.push({
          label: 'Send Selection To…',
          submenu: sendTargets
            .filter(([, id]) => id !== inst.providerId)
            .map(([label, id]) => ({
              label,
              click: () => this.callbacks.onSendSelection(inst.id, selText, id),
            })),
        });
        template.push({ type: 'separator' });
      } else if (params.selectionText) {
        template.push({ type: 'separator' });
      }
      template.push(
        {
          label: 'Back',
          enabled: wc.navigationHistory.canGoBack(),
          click: () => wc.navigationHistory.goBack(),
        },
        {
          label: 'Forward',
          enabled: wc.navigationHistory.canGoForward(),
          click: () => wc.navigationHistory.goForward(),
        },
        { label: 'Reload', click: () => wc.reload() },
        { type: 'separator' },
        {
          label: 'Open Page in Chrome Window',
          click: () => openUrlInChromeApp(wc.getURL() || inst.url),
        },
        {
          label: 'Reset Zoom',
          click: () => {
            wc.setZoomFactor(1);
            this.callbacks.onInstanceUpdated(inst.id, { zoomFactor: 1 });
          },
        }
      );
      Menu.buildFromTemplate(template).popup({ window: this.win });
    });

    wc.on('render-process-gone', (_e, details) => {
      if (details.reason !== 'clean-exit') {
        try {
          if (!this.win.isDestroyed() && this.win.contentView.children.includes(view)) {
            this.win.contentView.removeChildView(view);
          }
        } catch {
          // ignore detach failure on crashed view
        }
        this.views.delete(inst.id);
        this.darkCssKeys.delete(inst.id);
        this.callbacks.onInstanceUpdated(inst.id, {
          isLoading: false,
          audioPlaying: false,
          hibernated: true,
          memoryMb: undefined,
        });
      }
    });

    this.views.set(inst.id, view);
    wc.loadURL(inst.url).catch(() => {});
    return view;
  }

  applyLayout(
    visibleTargets: Array<{ instance: AiInstance; rect: Rect }>,
    topmostOverlay?: WebContentsView | null
  ): void {
    const cv = this.win.contentView;
    const keepVisible = new Set<WebContentsView>();

    for (const { instance, rect } of visibleTargets) {
      if (instance.hibernated) continue;
      const view = this.ensureView(instance);
      keepVisible.add(view);
      if (!cv.children.includes(view)) {
        cv.addChildView(view);
      }
      const nextRect: Rect = {
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(40, Math.round(rect.width)),
        height: Math.max(40, Math.round(rect.height)),
      };
      const prev = this.lastBounds.get(view);
      if (
        !prev ||
        prev.x !== nextRect.x ||
        prev.y !== nextRect.y ||
        prev.width !== nextRect.width ||
        prev.height !== nextRect.height
      ) {
        view.setBounds(nextRect);
        this.lastBounds.set(view, nextRect);
      }
    }

    // Detach any non-visible AI views without destroying them (zero reloads!)
    for (const view of this.views.values()) {
      if (!keepVisible.has(view) && cv.children.includes(view)) {
        cv.removeChildView(view);
      }
    }

    // Ensure transient overlay view always sits above AI views
    if (topmostOverlay) {
      cv.addChildView(topmostOverlay);
    }
  }

  async applyDarkCss(instanceId: string, enabled: boolean): Promise<void> {
    const view = this.get(instanceId);
    if (!view) return;
    const wc = view.webContents;
    const existing = this.darkCssKeys.get(instanceId);
    if (!enabled) {
      if (existing) {
        this.darkCssKeys.delete(instanceId);
        try {
          await wc.removeInsertedCSS(existing);
        } catch {
          // ignore
        }
      }
      return;
    }
    if (existing) {
      try {
        await wc.removeInsertedCSS(existing);
      } catch {
        // ignore
      }
    }
    try {
      const key = await wc.insertCSS(DARK_CSS_CONTENT);
      this.darkCssKeys.set(instanceId, key);
    } catch {
      // ignore
    }
  }

  async purgeLiveViewsMemory(): Promise<number> {
    let purged = 0;
    for (const view of [...this.views.values()]) {
      if (!view.webContents.isDestroyed()) {
        if (await purgeWebContentsMemory(view.webContents)) {
          purged++;
        }
      }
    }
    return purged;
  }

  disposeView(instanceId: string): void {
    const view = this.views.get(instanceId);
    if (!view) return;
    this.views.delete(instanceId);
    this.darkCssKeys.delete(instanceId);
    try {
      if (this.win && !this.win.isDestroyed() && this.win.contentView.children.includes(view)) {
        this.win.contentView.removeChildView(view);
      }
      if (!view.webContents.isDestroyed()) {
        view.webContents.close({ waitForBeforeUnload: false });
      }
    } catch {
      // ignore teardown errors
    }
  }

  disposeAllExcept(keepIds: Set<string>): number {
    let count = 0;
    for (const id of [...this.views.keys()]) {
      if (!keepIds.has(id)) {
        this.disposeView(id);
        count++;
      }
    }
    return count;
  }

  disposeAll(): void {
    for (const id of [...this.views.keys()]) {
      this.disposeView(id);
    }
  }
}
