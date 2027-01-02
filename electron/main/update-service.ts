import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { app, shell } from 'electron';
import { UpdateState } from '../../shared/types';

export const DEFAULT_UPDATE_REPO = 'Piedusty/For-All';

export type InstallMethod = NonNullable<UpdateState['installMethod']>;

interface GitHubAsset {
  name: string;
  browser_download_url: string;
  size?: number;
  digest?: string | null;
}

interface GitHubRelease {
  tag_name?: string;
  name?: string;
  body?: string;
  html_url?: string;
  published_at?: string;
  assets?: GitHubAsset[];
}

export interface UpdateServiceOptions {
  updatesDir?: string;
  currentVersion?: string;
  platform?: NodeJS.Platform;
  installDir?: string;
  binLink?: string;
  execPath?: string;
  env?: NodeJS.ProcessEnv;
  apiBaseUrl?: string;
  parentPid?: number;
  openPath?: (filePath: string) => Promise<string>;
  showItemInFolder?: (filePath: string) => void;
  openExternal?: (url: string) => Promise<void>;
  allowLoopbackHttp?: boolean;
}

const UPDATE_ARTIFACT_RE = /\.(?:exe|tar\.gz|deb|AppImage|blockmap)$/i;
const UPDATE_VERSION_RE = /^for-all[-_](?:setup[-_])?(\d+\.\d+\.\d+)(?:[-._+]|$)/i;

export function normalizeRepoSlug(raw: string | undefined): string {
  const safe = typeof raw === 'string' ? raw : '';
  const clean = safe.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean) ? clean : DEFAULT_UPDATE_REPO;
}

function isValidRepoSlug(raw: string): boolean {
  const clean = raw.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\.git$/i, '').replace(/\/+$/, '');
  return /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(clean);
}

export function parseSemver(ver: string): [number, number, number] {
  const clean = (ver || '').trim().replace(/^v/i, '').split('-')[0];
  const parts = clean.split('.').map((n) => parseInt(n, 10));
  return [
    Number.isFinite(parts[0]) ? parts[0] : 0,
    Number.isFinite(parts[1]) ? parts[1] : 0,
    Number.isFinite(parts[2]) ? parts[2] : 0,
  ];
}

export function compareSemver(aVer: string, bVer: string): number {
  const a = parseSemver(aVer);
  const b = parseSemver(bVer);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return 1;
    if (a[i] < b[i]) return -1;
  }
  return 0;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareSemver(latest, current) > 0;
}

export function extractVersionFromFilename(fileName: string): string | null {
  const base = path.basename(fileName).replace(/\.part$/i, '');
  if (!UPDATE_ARTIFACT_RE.test(base)) return null;
  const match = base.match(UPDATE_VERSION_RE);
  return match ? match[1] : null;
}

export function detectInstallMethod(
  platform: NodeJS.Platform = process.platform,
  execPath: string = process.execPath,
  env: NodeJS.ProcessEnv = process.env,
  localInstallDir: string = path.join(os.homedir(), '.local', 'opt', 'for-all')
): InstallMethod {
  if (platform === 'win32') return 'nsis';
  if (platform === 'linux') {
    if (env.SNAP) return 'snap';
    if (env.APPIMAGE) return 'appimage';
    const normExec = path.resolve(execPath);
    const normLocal = path.resolve(localInstallDir);
    if (normExec.startsWith(normLocal + path.sep)) return 'tar';
    if (normExec.startsWith('/opt/') || normExec.startsWith('/usr/')) return 'deb';
    if (fs.existsSync(localInstallDir)) return 'tar';
    return 'unknown';
  }
  return 'unknown';
}

export function cleanupUpdateFiles(
  updatesDir: string,
  opts: {
    removeAll?: boolean;
    removeNonNewerThan?: string;
    removeParts?: boolean;
    excludeNames?: Set<string>;
    protectedPaths?: Set<string>;
  } = {}
): { deleted: string[]; failed: string[] } {
  const deleted: string[] = [];
  const failed: string[] = [];
  if (!updatesDir || !fs.existsSync(updatesDir)) return { deleted, failed };

  const protectedResolved = new Set<string>();
  for (const p of opts.protectedPaths || []) {
    if (p) protectedResolved.add(path.resolve(p));
  }

  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(updatesDir, { withFileTypes: true });
  } catch {
    return { deleted, failed };
  }

  for (const ent of entries) {
    if (!ent.isFile() && !ent.isSymbolicLink()) continue;
    const name = ent.name;
    if (opts.excludeNames?.has(name)) continue;
    const fullPath = path.join(updatesDir, name);
    if (protectedResolved.has(path.resolve(fullPath))) continue;

    let shouldDelete = false;
    const isPart = /\.part$/i.test(name);
    const baseName = isPart ? name.replace(/\.part$/i, '') : name;
    const isUpdateArtifact = UPDATE_ARTIFACT_RE.test(baseName);

    if (isPart && (opts.removeParts ?? true)) {
      shouldDelete = true;
    } else if (isUpdateArtifact) {
      if (opts.removeAll) {
        shouldDelete = true;
      } else if (opts.removeNonNewerThan) {
        const ver = extractVersionFromFilename(baseName);
        if (ver && compareSemver(ver, opts.removeNonNewerThan) <= 0) {
          shouldDelete = true;
        }
      }
    }

    if (!shouldDelete) continue;
    try {
      fs.unlinkSync(fullPath);
      deleted.push(name);
    } catch {
      failed.push(name);
    }
  }
  return { deleted, failed };
}

function assertAllowedUrl(url: string, allowLoopbackHttp = false): URL {
  const parsed = new URL(url);
  if (parsed.protocol === 'https:') return parsed;
  if (
    allowLoopbackHttp &&
    parsed.protocol === 'http:' &&
    (parsed.hostname === '127.0.0.1' || parsed.hostname === 'localhost')
  ) {
    return parsed;
  }
  throw new Error('Only HTTPS update URLs are allowed.');
}

function httpsGetJson(
  url: string,
  userAgent: string,
  maxRedirects = 5,
  allowLoopbackHttp = false
): Promise<GitHubRelease> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = assertAllowedUrl(url, allowLoopbackHttp);
    } catch (e) {
      reject(e);
      return;
    }
    const transport = parsed.protocol === 'http:' ? require('http') : https;
    const req = transport.get(
      parsed,
      {
        headers: {
          'User-Agent': userAgent,
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
        timeout: 12_000,
      },
      (res: import('http').IncomingMessage) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400 && res.headers.location && maxRedirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          httpsGetJson(next, userAgent, maxRedirects - 1, allowLoopbackHttp).then(resolve, reject);
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`GitHub returned HTTP ${code}`));
          return;
        }
        const chunks: Buffer[] = [];
        res.on('data', (c) => chunks.push(Buffer.from(c)));
        res.on('end', () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString('utf-8')) as GitHubRelease);
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on('timeout', () => {
      req.destroy(new Error('Update check timed out.'));
    });
    req.on('error', reject);
  });
}

function downloadFile(
  url: string,
  destPath: string,
  userAgent: string,
  onProgress: (pct: number) => void,
  maxRedirects = 6,
  allowLoopbackHttp = false
): Promise<void> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = assertAllowedUrl(url, allowLoopbackHttp);
    } catch (e) {
      reject(e);
      return;
    }
    const transport = parsed.protocol === 'http:' ? require('http') : https;
    const req = transport.get(
      parsed,
      {
        headers: { 'User-Agent': userAgent },
        timeout: 60_000,
      },
      (res: import('http').IncomingMessage) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400 && res.headers.location && maxRedirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          downloadFile(next, destPath, userAgent, onProgress, maxRedirects - 1, allowLoopbackHttp).then(
            resolve,
            reject
          );
          return;
        }
        if (code < 200 || code >= 300) {
          res.resume();
          reject(new Error(`Download failed (HTTP ${code})`));
          return;
        }
        const total = parseInt(String(res.headers['content-length'] || '0'), 10);
        let received = 0;
        let lastPct = -1;
        fs.mkdirSync(path.dirname(destPath), { recursive: true });
        const tmpPath = `${destPath}.part`;
        const ws = fs.createWriteStream(tmpPath);
        let cleaned = false;
        const cleanupTemp = () => {
          if (cleaned) return;
          cleaned = true;
          try { ws.destroy(); } catch { /* ignore */ }
          try { if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath); } catch { /* ignore */ }
        };
        res.on('data', (chunk: Buffer) => {
          received += chunk.length;
          if (total > 0) {
            const pct = Math.min(100, Math.round((received / total) * 100));
            if (pct !== lastPct) {
              lastPct = pct;
              onProgress(pct);
            }
          }
        });
        res.on('error', (err) => {
          cleanupTemp();
          reject(err);
        });
        req.on('error', cleanupTemp);
        req.on('timeout', cleanupTemp);
        res.pipe(ws);
        ws.on('finish', () => {
          if (cleaned) return;
          ws.close(() => {
            try {
              fs.renameSync(tmpPath, destPath);
              cleaned = true;
              onProgress(100);
              resolve();
            } catch (e) {
              cleanupTemp();
              reject(e);
            }
          });
        });
        ws.on('error', (err) => {
          cleanupTemp();
          reject(err);
        });
      }
    );
    req.on('timeout', () => req.destroy(new Error('Download timed out.')));
    req.on('error', reject);
  });
}

function sha256File(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
    rs.on('error', reject);
  });
}

export function pickBestAsset(
  assets: GitHubAsset[],
  platform: NodeJS.Platform = process.platform,
  installMethod?: InstallMethod
): GitHubAsset | null {
  if (!assets.length) return null;
  if (platform === 'win32') {
    return (
      assets.find((a) => /setup.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name)) ||
      null
    );
  }
  if (platform === 'linux') {
    if (installMethod === 'snap') return null;
    if (installMethod === 'appimage') {
      return (
        assets.find((a) => /\.AppImage$/i.test(a.name)) ||
        assets.find((a) => /linux-x64\.tar\.gz$/i.test(a.name)) ||
        assets.find((a) => /\.deb$/i.test(a.name)) ||
        null
      );
    }
    if (installMethod === 'deb') {
      return (
        assets.find((a) => /\.deb$/i.test(a.name)) ||
        assets.find((a) => /linux-x64\.tar\.gz$/i.test(a.name)) ||
        assets.find((a) => /\.AppImage$/i.test(a.name)) ||
        null
      );
    }
    if (installMethod === 'tar') {
      return (
        assets.find((a) => /linux-x64\.tar\.gz$/i.test(a.name)) ||
        assets.find((a) => /\.AppImage$/i.test(a.name)) ||
        assets.find((a) => /\.deb$/i.test(a.name)) ||
        null
      );
    }
    return (
      assets.find((a) => /\.AppImage$/i.test(a.name)) ||
      assets.find((a) => /linux-x64\.tar\.gz$/i.test(a.name)) ||
      assets.find((a) => /\.deb$/i.test(a.name)) ||
      null
    );
  }
  return assets[0] || null;
}

export class UpdateService {
  private state: UpdateState;
  private onChange: (next: UpdateState) => void;
  private selectedAsset: GitHubAsset | null = null;
  private busy = false;
  private checkSeq = 0;
  private readonly updatesDir: string;
  private readonly currentVersion: string;
  private readonly platform: NodeJS.Platform;
  private readonly installDir: string;
  private readonly binLink: string;
  private readonly execPath: string;
  private readonly env: NodeJS.ProcessEnv;
  private readonly apiBaseUrl: string;
  private readonly parentPid: number;
  private readonly openPathFn: (filePath: string) => Promise<string>;
  private readonly showItemInFolderFn: (filePath: string) => void;
  private readonly openExternalFn: (url: string) => Promise<void>;
  private readonly allowLoopbackHttp: boolean;
  private readonly installMethod: InstallMethod;

  constructor(onChange: (next: UpdateState) => void, opts: UpdateServiceOptions = {}) {
    this.onChange = onChange;
    this.platform = opts.platform ?? process.platform;
    this.currentVersion = opts.currentVersion ?? app.getVersion();
    this.updatesDir = opts.updatesDir ?? path.join(app.getPath('userData'), 'updates');
    this.installDir = opts.installDir ?? path.join(os.homedir(), '.local', 'opt', 'for-all');
    this.binLink = opts.binLink ?? path.join(os.homedir(), '.local', 'bin', 'for-all');
    this.execPath = opts.execPath ?? process.execPath;
    this.env = opts.env ?? process.env;
    this.apiBaseUrl = (opts.apiBaseUrl ?? 'https://api.github.com').replace(/\/+$/, '');
    this.parentPid = opts.parentPid ?? process.pid;
    this.openPathFn = opts.openPath ?? ((p) => shell.openPath(p));
    this.showItemInFolderFn = opts.showItemInFolder ?? ((p) => shell.showItemInFolder(p));
    this.openExternalFn = opts.openExternal ?? ((u) => shell.openExternal(u));
    this.allowLoopbackHttp = Boolean(opts.allowLoopbackHttp);
    this.installMethod = detectInstallMethod(this.platform, this.execPath, this.env, this.installDir);

    this.state = {
      status: 'idle',
      currentVersion: this.currentVersion,
      repo: DEFAULT_UPDATE_REPO,
      installMethod: this.installMethod,
      downloadProgress: 0,
    };

    // Automatically remove leftover .part files and installers for <= currentVersion on startup
    this.cleanupStaleDownloads();
  }

  private getProtectedPaths(): Set<string> {
    const set = new Set<string>();
    if (this.env.APPIMAGE) {
      set.add(path.resolve(this.env.APPIMAGE));
    }
    return set;
  }

  cleanupStaleDownloads(): { deleted: string[]; failed: string[] } {
    const res = cleanupUpdateFiles(this.updatesDir, {
      removeNonNewerThan: this.currentVersion,
      removeParts: true,
      protectedPaths: this.getProtectedPaths(),
    });
    // Retry once shortly on Windows if the NSIS installer was still releasing its file handle
    if (res.failed.length > 0 && this.platform === 'win32') {
      const timer = setTimeout(() => {
        cleanupUpdateFiles(this.updatesDir, {
          removeNonNewerThan: this.currentVersion,
          removeParts: true,
          protectedPaths: this.getProtectedPaths(),
        });
      }, 2_500);
      timer.unref?.();
    }
    return res;
  }

  private userAgent(): string {
    return `ForAll-Updater/${this.currentVersion}`;
  }

  getState(): UpdateState {
    return { ...this.state };
  }

  private setState(patch: Partial<UpdateState>): void {
    this.state = { ...this.state, ...patch };
    this.onChange(this.getState());
  }

  async check(repoSlug?: string, quiet = false): Promise<UpdateState> {
    if (typeof repoSlug === 'string' && repoSlug.trim().length > 0 && !isValidRepoSlug(repoSlug)) {
      if (!quiet) {
        this.setState({
          status: 'error',
          repo: repoSlug.trim(),
          lastCheckedAt: Date.now(),
          error: 'Invalid GitHub repository format. Expected "owner/repo".',
        });
      }
      return this.getState();
    }
    const cleanInput = typeof repoSlug === 'string' && repoSlug.trim().length > 0 ? repoSlug : this.state.repo;
    const repo = normalizeRepoSlug(cleanInput);
    // Allow a manual check to supersede an older in-flight check so it never returns stale 'up-to-date'
    if (this.busy && quiet) return this.getState();
    const mySeq = ++this.checkSeq;
    this.busy = true;
    this.selectedAsset = null;
    this.setState({
      status: 'checking',
      repo,
      installMethod: this.installMethod,
      latestVersion: undefined,
      releaseName: undefined,
      releaseNotes: undefined,
      assetName: undefined,
      assetSizeBytes: undefined,
      assetDownloadUrl: undefined,
      downloadedPath: undefined,
      error: undefined,
      downloadProgress: 0,
    });
    try {
      const release = await httpsGetJson(
        `${this.apiBaseUrl}/repos/${repo}/releases/latest`,
        this.userAgent(),
        5,
        this.allowLoopbackHttp
      );
      if (mySeq !== this.checkSeq) return this.getState();
      const latestRaw = (release.tag_name || release.name || '').trim();
      const latestVersion = latestRaw.replace(/^v/i, '');
      if (!latestVersion) {
        throw new Error('Latest release has no version tag.');
      }
      const asset = pickBestAsset(release.assets || [], this.platform, this.installMethod);
      this.selectedAsset = asset;
      const newer = isNewerVersion(latestVersion, this.currentVersion);
      this.setState({
        status: newer ? 'available' : 'up-to-date',
        repo,
        installMethod: this.installMethod,
        latestVersion,
        releaseName: release.name || latestRaw,
        releaseNotes: (release.body || '').slice(0, 4000),
        releaseUrl: release.html_url || `https://github.com/${repo}/releases/latest`,
        publishedAt: release.published_at,
        assetName: asset?.name,
        assetSizeBytes: asset?.size,
        assetDownloadUrl: asset?.browser_download_url,
        lastCheckedAt: Date.now(),
        error: undefined,
      });
    } catch (err) {
      if (mySeq !== this.checkSeq) return this.getState();
      if (!quiet) {
        this.setState({
          status: 'error',
          repo,
          lastCheckedAt: Date.now(),
          error: err instanceof Error ? err.message : String(err),
        });
      } else {
        this.setState({
          status: 'idle',
          repo,
          lastCheckedAt: Date.now(),
        });
      }
    } finally {
      if (mySeq === this.checkSeq) {
        this.busy = false;
      }
    }
    return this.getState();
  }

  async download(): Promise<UpdateState> {
    if (this.busy || !this.selectedAsset?.browser_download_url) return this.getState();
    this.busy = true;
    const asset = this.selectedAsset;
    const safeName = path.basename(asset.name).replace(/[^A-Za-z0-9._-]/g, '_');
    const destPath = path.join(this.updatesDir, safeName);

    // Delete any previously downloaded update packages and stale .part files before saving the new one
    cleanupUpdateFiles(this.updatesDir, {
      removeAll: true,
      removeParts: true,
      excludeNames: new Set([safeName, `${safeName}.part`]),
      protectedPaths: this.getProtectedPaths(),
    });

    this.setState({
      status: 'downloading',
      downloadProgress: 0,
      error: undefined,
      downloadedPath: undefined,
    });

    try {
      await downloadFile(
        asset.browser_download_url,
        destPath,
        this.userAgent(),
        (pct) => {
          this.setState({ status: 'downloading', downloadProgress: pct });
        },
        6,
        this.allowLoopbackHttp
      );

      const stat = fs.statSync(destPath);
      if (stat.size < 1024) {
        try { fs.unlinkSync(destPath); } catch { /* ignore */ }
        throw new Error('Downloaded file was unexpectedly small.');
      }

      if (asset.size && asset.size > 0 && stat.size !== asset.size) {
        try { fs.unlinkSync(destPath); } catch { /* ignore */ }
        throw new Error(`Downloaded file size mismatch (expected ${asset.size}, got ${stat.size}).`);
      }

      if (asset.digest && asset.digest.startsWith('sha256:')) {
        const expected = asset.digest.slice('sha256:'.length).trim().toLowerCase();
        const actual = (await sha256File(destPath)).toLowerCase();
        if (expected && actual !== expected) {
          try { fs.unlinkSync(destPath); } catch { /* ignore */ }
          throw new Error('SHA-256 checksum mismatch — download deleted for safety.');
        }
      }

      if (this.platform === 'linux' && /\.AppImage$/i.test(safeName)) {
        fs.chmodSync(destPath, 0o755);
      }

      this.setState({
        status: 'ready',
        downloadProgress: 100,
        downloadedPath: destPath,
      });
    } catch (err) {
      this.setState({
        status: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      this.busy = false;
    }
    return this.getState();
  }

  async installAndRestart(quitApp: () => void): Promise<{ ok: boolean; message: string }> {
    const filePath = this.state.downloadedPath;
    if (!filePath || !fs.existsSync(filePath)) {
      return { ok: false, message: 'No downloaded update found.' };
    }

    if (this.platform === 'win32') {
      const installDir = path.win32.dirname(this.execPath);
      const isPerMachine = /\\Program Files( \(x86\))?(?:\\|$)/i.test(installDir);
      const errMsg = await this.openPathFn(filePath);
      if (errMsg) return { ok: false, message: errMsg };
      setTimeout(() => quitApp(), 300);
      return {
        ok: true,
        message: isPerMachine
          ? `Launching installer — pick existing folder (${installDir}) if prompted so it upgrades in place.`
          : 'Launching installer and closing For All…',
      };
    }

    if (this.platform === 'linux') {
      if (this.installMethod === 'snap') {
        return {
          ok: false,
          message: 'Updates for the Snap version are managed by Ubuntu App Center (or run: sudo snap refresh for-all-workspace).',
        };
      }

      if (/\.tar\.gz$/i.test(filePath) && fs.existsSync(this.installDir)) {
        const script = [
          'set -e',
          'TAR_PATH="$1"',
          'INSTALL_DIR="$2"',
          'BIN_LINK="$3"',
          'PARENT_PID="$4"',
          'UPDATES_DIR="$5"',
          'RUNNING_APPIMAGE="$6"',
          'OPT_PARENT="$(dirname "$INSTALL_DIR")"',
          'STAGE="$OPT_PARENT/.for-all-ota-$$"',
          'BACKUP="$OPT_PARENT/.for-all-prev-$$"',
          'trap \'rm -rf "$STAGE"\' EXIT',
          'sleep 0.5',
          'i=0',
          'while [ "$i" -lt 75 ]; do',
          '  if ! kill -0 "$PARENT_PID" 2>/dev/null; then break; fi',
          '  sleep 0.2',
          '  i=$((i + 1))',
          'done',
          'rm -rf "$STAGE" "$BACKUP" && mkdir -p "$STAGE"',
          'tar -xzf "$TAR_PATH" -C "$STAGE" --strip-components=1',
          'SRC_DIR="$STAGE"',
          'if [ ! -f "$SRC_DIR/for-all" ]; then',
          '  rm -rf "$STAGE" && mkdir -p "$STAGE"',
          '  tar -xzf "$TAR_PATH" -C "$STAGE"',
          '  FOUND="$(find "$STAGE" -maxdepth 3 -name for-all -type f | head -n1)"',
          '  if [ -n "$FOUND" ]; then SRC_DIR="$(dirname "$FOUND")"; fi',
          'fi',
          'if [ -f "$SRC_DIR/for-all" ]; then',
          '  if [ -d "$INSTALL_DIR" ]; then mv "$INSTALL_DIR" "$BACKUP"; fi',
          '  if mv "$SRC_DIR" "$INSTALL_DIR"; then',
          '    rm -rf "$BACKUP"',
          '  else',
          '    [ -d "$BACKUP" ] && mv "$BACKUP" "$INSTALL_DIR" || true',
          '    exit 1',
          '  fi',
          '  chmod -R a+rX "$INSTALL_DIR" && chmod +x "$INSTALL_DIR/for-all"',
          '  if [ -f "$INSTALL_DIR/chrome_crashpad_handler" ]; then chmod +x "$INSTALL_DIR/chrome_crashpad_handler"; fi',
          '  ICON_BASE="$HOME/.local/share/icons/hicolor"',
          '  for sz in 16 32 48 128 256; do',
          '    if [ -f "$INSTALL_DIR/resources/icons/icon-${sz}.png" ]; then',
          '      mkdir -p "$ICON_BASE/${sz}x${sz}/apps"',
          '      cp "$INSTALL_DIR/resources/icons/icon-${sz}.png" "$ICON_BASE/${sz}x${sz}/apps/for-all.png" 2>/dev/null || true',
          '    fi',
          '  done',
          '  rm -f "$TAR_PATH" 2>/dev/null || true',
          '  if [ -n "$UPDATES_DIR" ] && [ -d "$UPDATES_DIR" ]; then',
          '    find "$UPDATES_DIR" -maxdepth 1 -type f \\( -name "*.part" -o -iname "for-all-*.tar.gz" -o -iname "for-all-*.deb" -o -iname "for-all-setup-*.exe" -o -iname "for-all-*.AppImage" \\) | while IFS= read -r f; do',
          '      if [ -n "$RUNNING_APPIMAGE" ] && [ "$f" = "$RUNNING_APPIMAGE" ]; then continue; fi',
          '      rm -f "$f" 2>/dev/null || true',
          '    done',
          '  fi',
          '  unset ELECTRON_RUN_AS_NODE',
          '  if [ -x "$BIN_LINK" ]; then',
          '    nohup "$BIN_LINK" >/dev/null 2>&1 &',
          '  else',
          '    nohup "$INSTALL_DIR/for-all" >/dev/null 2>&1 &',
          '  fi',
          'else',
          '  exit 1',
          'fi',
        ].join('\n');
        const child = spawn(
          'bash',
          [
            '-c',
            script,
            '_',
            filePath,
            this.installDir,
            this.binLink,
            String(this.parentPid),
            this.updatesDir,
            this.env.APPIMAGE ? path.resolve(this.env.APPIMAGE) : '',
          ],
          {
            detached: true,
            stdio: 'ignore',
          }
        );
        child.unref();
        setTimeout(() => quitApp(), 300);
        return { ok: true, message: 'Installing update & restarting For All…' };
      }

      if (/\.AppImage$/i.test(filePath)) {
        const script = [
          'set -e',
          'APPIMAGE_PATH="$1"',
          'PARENT_PID="$2"',
          'sleep 0.5',
          'i=0',
          'while [ "$i" -lt 75 ]; do',
          '  if ! kill -0 "$PARENT_PID" 2>/dev/null; then break; fi',
          '  sleep 0.2',
          '  i=$((i + 1))',
          'done',
          'unset ELECTRON_RUN_AS_NODE',
          'nohup "$APPIMAGE_PATH" >/dev/null 2>&1 &',
        ].join('\n');
        const child = spawn('bash', ['-c', script, '_', filePath, String(this.parentPid)], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        setTimeout(() => quitApp(), 300);
        return { ok: true, message: 'Starting updated AppImage…' };
      }

      this.showItemInFolderFn(filePath);
      return {
        ok: true,
        message: 'Update downloaded — opened folder so you can install the package.',
      };
    }

    this.showItemInFolderFn(filePath);
    return { ok: true, message: 'Update downloaded — opened in folder.' };
  }

  openReleasePage(): void {
    const url = this.state.releaseUrl || `https://github.com/${this.state.repo}/releases/latest`;
    if (/^https:\/\//i.test(url)) {
      this.openExternalFn(url).catch(() => {});
    }
  }
}
