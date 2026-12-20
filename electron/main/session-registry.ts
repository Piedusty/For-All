import { spawn } from 'child_process';
import fs from 'fs';
import { BaseWindow, shell, session, WebContentsView } from 'electron';

const ALLOWED_PERMISSIONS = new Set([
  'clipboard-read',
  'clipboard-sanitized-write',
  'media',
  'notifications',
  'fullscreen',
]);

const AUTH_POPUP_HOST_PATTERNS = [
  /(^|\.)login\.microsoftonline\.com$/i,
  /(^|\.)login\.live\.com$/i,
  /(^|\.)account\.live\.com$/i,
  /(^|\.)appleid\.apple\.com$/i,
  /(^|\.)auth0\.com$/i,
  /(^|\.)challenges\.cloudflare\.com$/i,
  /(^|\.)openai\.com$/i,
  /(^|\.)auth\.openai\.com$/i,
  /(^|\.)chatgpt\.com$/i,
  /(^|\.)claude\.ai$/i,
  /(^|\.)anthropic\.com$/i,
  /(^|\.)deepseek\.com$/i,
  /(^|\.)perplexity\.ai$/i,
  /(^|\.)x\.ai$/i,
  /(^|\.)grok\.com$/i,
  /(^|\.)x\.com$/i,
  /(^|\.)twitter\.com$/i,
  /(^|\.)mistral\.ai$/i,
  /(^|\.)qwen\.ai$/i,
  /(^|\.)meta\.ai$/i,
  /(^|\.)facebook\.com$/i,
  /(^|\.)stripe\.com$/i,
];

function getBaseDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  return parts.slice(-2).join('.');
}

export function findChromeExecutable(): string | null {
  const candidates =
    process.platform === 'win32'
      ? [
          'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
          'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
          process.env.LOCALAPPDATA
            ? `${process.env.LOCALAPPDATA}\\Google\\Chrome\\Application\\chrome.exe`
            : '',
        ]
      : process.platform === 'linux'
        ? [
            '/usr/bin/google-chrome',
            '/usr/bin/google-chrome-stable',
            '/usr/bin/chromium',
            '/usr/bin/chromium-browser',
            '/usr/bin/brave-browser',
            '/snap/bin/chromium',
          ]
        : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return candidates.filter(Boolean).find((p) => fs.existsSync(p)) || null;
}

export function openUrlInChromeApp(url: string): boolean {
  const chrome = findChromeExecutable();
  if (!chrome) {
    shell.openExternal(url);
    return false;
  }
  try {
    const child = spawn(chrome, [`--app=${url}`], { detached: true, stdio: 'ignore' });
    child.unref();
    return true;
  } catch {
    shell.openExternal(url);
    return false;
  }
}

export class SessionRegistry {
  private configured = new Set<string>();
  private chromeAvailable: boolean;

  constructor() {
    this.chromeAvailable = findChromeExecutable() !== null;
  }

  isChromeAvailable(): boolean {
    return this.chromeAvailable;
  }

  ensureSession(partition: string): Electron.Session {
    const ses = session.fromPartition(partition);
    if (this.configured.has(partition)) return ses;
    this.configured.add(partition);

    ses.setPermissionRequestHandler((_wc, permission, callback) => {
      callback(ALLOWED_PERMISSIONS.has(permission));
    });

    ses.setPermissionCheckHandler((_wc, permission) => {
      return ALLOWED_PERMISSIONS.has(permission);
    });

    return ses;
  }

  async clearPartition(partition: string): Promise<void> {
    const ses = session.fromPartition(partition);
    await ses.clearStorageData();
    await ses.clearCache();
  }

  isAuthOrSameOriginPopup(popupUrl: string, parentUrl: string): boolean {
    if (!popupUrl || popupUrl === 'about:blank') return true;
    try {
      const target = new URL(popupUrl);
      if (target.protocol !== 'http:' && target.protocol !== 'https:') return false;
      const host = target.hostname.toLowerCase();
      if (host === 'accounts.google.com') return false; // handled via honest notice
      if (AUTH_POPUP_HOST_PATTERNS.some((re) => re.test(host))) return true;
      if (parentUrl) {
        const parent = new URL(parentUrl);
        if (getBaseDomain(host) === getBaseDomain(parent.hostname)) return true;
      }
      return false;
    } catch {
      return false;
    }
  }

  isGoogleAccountsUrl(url: string): boolean {
    try {
      const u = new URL(url);
      return u.hostname.toLowerCase() === 'accounts.google.com';
    } catch {
      return false;
    }
  }

  openControlledAuthWindow(
    parent: BaseWindow,
    partition: string,
    url: string,
    titleHint = 'Sign In'
  ): void {
    const popup = new BaseWindow({
      parent,
      width: 520,
      height: 680,
      minWidth: 400,
      minHeight: 500,
      title: titleHint,
      autoHideMenuBar: true,
      backgroundColor: '#1a1a1d',
    });

    const childView = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    popup.contentView.addChildView(childView);

    const resize = () => {
      if (popup.isDestroyed()) return;
      const [w, h] = popup.getContentSize();
      childView.setBounds({ x: 0, y: 0, width: w, height: h });
    };
    resize();
    popup.on('resize', resize);

    childView.webContents.on('page-title-updated', (_e, title) => {
      if (!popup.isDestroyed() && title) popup.setTitle(title);
    });

    childView.webContents.setWindowOpenHandler(({ url: nested }) => {
      if (nested.startsWith('http://') || nested.startsWith('https://')) {
        childView.webContents.loadURL(nested).catch(() => {});
      }
      return { action: 'deny' };
    });

    popup.on('closed', () => {
      if (!childView.webContents.isDestroyed()) {
        childView.webContents.close({ waitForBeforeUnload: false });
      }
    });

    childView.webContents.loadURL(url).catch(() => {});
  }
}
