import { BaseWindow, clipboard, Menu, shell, WebContentsView } from 'electron';
import { AiInstance, Rect } from '../../shared/types';
import { openUrlInChromeApp, SessionRegistry } from './session-registry';

export interface ViewPoolCallbacks {
  onInstanceUpdated: (instanceId: string, patch: Partial<AiInstance>) => void;
  onInstanceFocused: (instanceId: string) => void;
  onOpenExternalLinkInTab: (url: string) => void;
  onGoogleBlocked: (instanceId: string, url: string) => void;
  onBeforeInputEvent: (input: Electron.Input, event: Electron.Event) => void;
  getOpenExternalInTab: () => boolean;
}

export class ViewPool {
  private views = new Map<string, WebContentsView>();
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

    wc.on('did-navigate', (_e, url) => {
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
      if (favicons && favicons.length > 0) {
        this.callbacks.onInstanceUpdated(inst.id, { faviconUrl: favicons[0] });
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
        this.sessions.openControlledAuthWindow(this.win, inst.partition, url, `${inst.name} Sign In`);
        return { action: 'deny' };
      }
      if (url.startsWith('https://') || url.startsWith('http://')) {
        if (this.callbacks.getOpenExternalInTab()) {
          this.callbacks.onOpenExternalLinkInTab(url);
        } else {
          shell.openExternal(url);
        }
      }
      return { action: 'deny' };
    });

    // Guard blank auth popups so Google OAuth shows the honest floating notice instead of a blocked error screen
    wc.on('did-create-window', (childWin) => {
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
        if (nested.startsWith('http://') || nested.startsWith('https://')) {
          childWin.webContents.loadURL(nested).catch(() => {});
        }
        return { action: 'deny' };
      });
    });

    // Native right-click menu
    wc.on('context-menu', (_e, params) => {
      const template: Electron.MenuItemConstructorOptions[] = [];
      if (params.linkURL) {
        template.push(
          {
            label: 'Open Link in New Internal Tab',
            click: () => this.callbacks.onOpenExternalLinkInTab(params.linkURL),
          },
          {
            label: 'Open Link in Default Browser',
            click: () => shell.openExternal(params.linkURL),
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
        template.push({ role: 'copy' }, { type: 'separator' });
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
        this.callbacks.onInstanceUpdated(inst.id, { isLoading: false, hibernated: true });
        this.views.delete(inst.id);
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
      view.setBounds({
        x: Math.round(rect.x),
        y: Math.round(rect.y),
        width: Math.max(40, Math.round(rect.width)),
        height: Math.max(40, Math.round(rect.height)),
      });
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

  disposeView(instanceId: string): void {
    const view = this.views.get(instanceId);
    if (!view) return;
    this.views.delete(instanceId);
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

  disposeAll(): void {
    for (const id of [...this.views.keys()]) {
      this.disposeView(id);
    }
  }
}
