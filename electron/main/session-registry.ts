import { spawn } from 'child_process';
import fs from 'fs';
import { BaseWindow, shell, session, WebContentsView } from 'electron';
import { isCrostiniLinux } from './linux-env';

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
  /(^|\.)duck\.ai$/i,
  /(^|\.)duckduckgo\.com$/i,
  /(^|\.)stripe\.com$/i,
];

const TWO_LEVEL_PUBLIC_SUFFIXES = new Set([
  'co',
  'com',
  'org',
  'net',
  'ac',
  'gov',
  'edu',
  'mil',
  'ne',
  'or',
  'go',
]);

function getBaseDomain(hostname: string): string {
  const parts = hostname.toLowerCase().split('.').filter(Boolean);
  if (parts.length <= 2) return parts.join('.');
  const last = parts[parts.length - 1];
  const secondLast = parts[parts.length - 2];
  if (last.length === 2 && TWO_LEVEL_PUBLIC_SUFFIXES.has(secondLast) && parts.length >= 3) {
    return parts.slice(-3).join('.');
  }
  return parts.slice(-2).join('.');
}

function isSafeHttpUrl(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl.trim());
    return parsed.protocol === 'https:' || parsed.protocol === 'http:';
  } catch {
    return false;
  }
}

/**
 * Strip Electron / app-name tokens from the default Chromium UA string so web
 * apps like Gemini don't stall on streaming responses after seeing "Electron/".
 */
export function buildCleanUserAgent(rawUa: string): string {
  return rawUa
    .replace(/\s*ForAll\/[^\s]+/gi, '')
    .replace(/\s*Electron\/[^\s]+/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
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
            '/usr/bin/brave',
            '/snap/bin/google-chrome',
            '/snap/bin/chromium',
            '/snap/bin/brave',
            '/var/lib/flatpak/exports/bin/com.google.Chrome',
            '/var/lib/flatpak/exports/bin/org.chromium.Chromium',
            '/var/lib/flatpak/exports/bin/com.brave.Browser',
          ]
        : ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'];
  return candidates.filter(Boolean).find((p) => fs.existsSync(p)) || null;
}

export function openUrlInChromeApp(url: string): boolean {
  const safeUrl = (url || '').trim();
  if (!isSafeHttpUrl(safeUrl)) return false;
  // On ChromeOS Flex Crostini, garcon-url-handler opens links directly in the signed-in host Chrome browser!
  if (isCrostiniLinux()) {
    shell.openExternal(safeUrl).catch(() => {});
    return false;
  }
  const chrome = findChromeExecutable();
  if (!chrome) {
    shell.openExternal(safeUrl).catch(() => {});
    return false;
  }
  try {
    const child = spawn(chrome, [`--app=${safeUrl}`], { detached: true, stdio: 'ignore' });
    child.on('error', () => {
      shell.openExternal(safeUrl).catch(() => {});
    });
    child.unref();
    return true;
  } catch {
    shell.openExternal(safeUrl).catch(() => {});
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

    const cleanUa = buildCleanUserAgent(ses.getUserAgent());
    if (cleanUa) {
      ses.setUserAgent(cleanUa);
    }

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
    titleHint = 'Sign In',
    onGoogleBlocked?: (blockedUrl: string) => void
  ): void {
    if (!isSafeHttpUrl(url)) return;
    if (this.isGoogleAccountsUrl(url)) {
      onGoogleBlocked?.(url);
      return;
    }

    const popup = new BaseWindow({
      parent,
      width: 520,
      height: 680,
      minWidth: 400,
      minHeight: 500,
      resizable: true,
      title: titleHint,
      autoHideMenuBar: true,
      backgroundColor: '#1a1a1d',
    });
    if (process.platform === 'linux') {
      popup.removeMenu();
    }

    const childView = new WebContentsView({
      webPreferences: {
        partition,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    popup.contentView.addChildView(childView);

    let resizeTimer: NodeJS.Timeout | null = null;
    const resize = () => {
      if (popup.isDestroyed()) return;
      const cb = popup.getContentBounds();
      childView.setBounds({
        x: 0,
        y: 0,
        width: Math.max(100, Math.round(cb.width)),
        height: Math.max(100, Math.round(cb.height)),
      });
    };
    const scheduleResize = () => {
      resize();
      if (process.platform === 'linux') {
        if (resizeTimer) clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
          resizeTimer = null;
          resize();
        }, 120);
      }
    };
    resize();
    popup.on('resize', scheduleResize);

    const checkGoogle = (e: Electron.Event, navUrl: string) => {
      if (this.isGoogleAccountsUrl(navUrl)) {
        e.preventDefault();
        if (!popup.isDestroyed()) popup.close();
        onGoogleBlocked?.(url);
      }
    };
    childView.webContents.on('will-navigate', checkGoogle);
    childView.webContents.on('will-redirect', checkGoogle);

    childView.webContents.on('page-title-updated', (_e, title) => {
      if (!popup.isDestroyed() && title) popup.setTitle(title);
    });

    childView.webContents.setWindowOpenHandler(({ url: nested }) => {
      if (this.isGoogleAccountsUrl(nested)) {
        if (!popup.isDestroyed()) popup.close();
        onGoogleBlocked?.(url);
        return { action: 'deny' };
      }
      if (isSafeHttpUrl(nested) && !popup.isDestroyed()) {
        childView.webContents.loadURL(nested).catch(() => {});
      }
      return { action: 'deny' };
    });

    popup.on('closed', () => {
      if (resizeTimer) clearTimeout(resizeTimer);
      if (!childView.webContents.isDestroyed()) {
        childView.webContents.close({ waitForBeforeUnload: false });
      }
    });

    childView.webContents.loadURL(url).catch(() => {});
  }
}
