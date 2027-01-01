import crypto from 'crypto';
import fs from 'fs';
import https from 'https';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { app, shell } from 'electron';
import { UpdateState } from '../../shared/types';

export const DEFAULT_UPDATE_REPO = 'Piedusty/For-All';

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

export function isNewerVersion(latest: string, current: string): boolean {
  const a = parseSemver(latest);
  const b = parseSemver(current);
  for (let i = 0; i < 3; i++) {
    if (a[i] > b[i]) return true;
    if (a[i] < b[i]) return false;
  }
  return false;
}

function httpsGetJson(url: string, maxRedirects = 5): Promise<GitHubRelease> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new Error('Only HTTPS update URLs are allowed.');
    } catch (e) {
      reject(e);
      return;
    }
    const req = https.get(
      parsed,
      {
        headers: {
          'User-Agent': `ForAll-Updater/${app.getVersion()}`,
          Accept: 'application/vnd.github+json',
          'Cache-Control': 'no-cache',
        },
        timeout: 12_000,
      },
      (res) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400 && res.headers.location && maxRedirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          httpsGetJson(next, maxRedirects - 1).then(resolve, reject);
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
  onProgress: (pct: number) => void,
  maxRedirects = 6
): Promise<void> {
  return new Promise((resolve, reject) => {
    let parsed: URL;
    try {
      parsed = new URL(url);
      if (parsed.protocol !== 'https:') throw new Error('Refusing non-HTTPS download URL.');
    } catch (e) {
      reject(e);
      return;
    }
    const req = https.get(
      parsed,
      {
        headers: { 'User-Agent': `ForAll-Updater/${app.getVersion()}` },
        timeout: 60_000,
      },
      (res) => {
        const code = res.statusCode ?? 0;
        if (code >= 300 && code < 400 && res.headers.location && maxRedirects > 0) {
          res.resume();
          const next = new URL(res.headers.location, parsed).toString();
          downloadFile(next, destPath, onProgress, maxRedirects - 1).then(resolve, reject);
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

function pickBestAsset(assets: GitHubAsset[]): GitHubAsset | null {
  if (!assets.length) return null;
  if (process.platform === 'win32') {
    return (
      assets.find((a) => /setup.*\.exe$/i.test(a.name)) ||
      assets.find((a) => /\.exe$/i.test(a.name)) ||
      null
    );
  }
  if (process.platform === 'linux') {
    const localInstallDir = path.join(os.homedir(), '.local', 'opt', 'for-all');
    if (fs.existsSync(localInstallDir)) {
      const tar = assets.find((a) => /linux-x64\.tar\.gz$/i.test(a.name));
      if (tar) return tar;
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

  constructor(onChange: (next: UpdateState) => void) {
    this.onChange = onChange;
    this.state = {
      status: 'idle',
      currentVersion: app.getVersion(),
      repo: DEFAULT_UPDATE_REPO,
      downloadProgress: 0,
    };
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
      latestVersion: undefined,
      releaseName: undefined,
      releaseNotes: undefined,
      assetName: undefined,
      assetSizeBytes: undefined,
      assetDownloadUrl: undefined,
      error: undefined,
      downloadProgress: 0,
    });
    try {
      const release = await httpsGetJson(`https://api.github.com/repos/${repo}/releases/latest`);
      if (mySeq !== this.checkSeq) return this.getState();
      const latestRaw = (release.tag_name || release.name || '').trim();
      const latestVersion = latestRaw.replace(/^v/i, '');
      if (!latestVersion) {
        throw new Error('Latest release has no version tag.');
      }
      const asset = pickBestAsset(release.assets || []);
      this.selectedAsset = asset;
      const newer = isNewerVersion(latestVersion, app.getVersion());
      this.setState({
        status: newer ? 'available' : 'up-to-date',
        repo,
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
    const destDir = path.join(app.getPath('userData'), 'updates');
    const destPath = path.join(destDir, safeName);

    this.setState({
      status: 'downloading',
      downloadProgress: 0,
      error: undefined,
      downloadedPath: undefined,
    });

    try {
      await downloadFile(asset.browser_download_url, destPath, (pct) => {
        this.setState({ status: 'downloading', downloadProgress: pct });
      });

      const stat = fs.statSync(destPath);
      if (stat.size < 1024) {
        throw new Error('Downloaded file was unexpectedly small.');
      }

      if (asset.digest && asset.digest.startsWith('sha256:')) {
        const expected = asset.digest.slice('sha256:'.length).trim().toLowerCase();
        const actual = (await sha256File(destPath)).toLowerCase();
        if (expected && actual !== expected) {
          fs.unlinkSync(destPath);
          throw new Error('SHA-256 checksum mismatch — download deleted for safety.');
        }
      }

      if (process.platform === 'linux' && /\.AppImage$/i.test(safeName)) {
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

    if (process.platform === 'win32') {
      const installDir = path.dirname(process.execPath);
      const isPerMachine = /\\Program Files( \(x86\))?\\/i.test(installDir);
      const errMsg = await shell.openPath(filePath);
      if (errMsg) return { ok: false, message: errMsg };
      setTimeout(() => quitApp(), 500);
      return {
        ok: true,
        message: isPerMachine
          ? `Launching installer — pick existing folder (${installDir}) if prompted so it upgrades in place.`
          : 'Launching installer and closing For All…',
      };
    }

    if (process.platform === 'linux') {
      const installDir = path.join(os.homedir(), '.local', 'opt', 'for-all');
      const binLink = path.join(os.homedir(), '.local', 'bin', 'for-all');
      if (/\.tar\.gz$/i.test(filePath) && fs.existsSync(installDir)) {
        const script = [
          'set -e',
          'TAR_PATH="$1"',
          'INSTALL_DIR="$2"',
          'BIN_LINK="$3"',
          'OPT_PARENT="$(dirname "$INSTALL_DIR")"',
          'sleep 1.2',
          'STAGE="$OPT_PARENT/.for-all-ota-$$"',
          'rm -rf "$STAGE" && mkdir -p "$STAGE"',
          'tar -xzf "$TAR_PATH" -C "$STAGE" --strip-components=1',
          'if [ -f "$STAGE/for-all" ]; then',
          '  rm -rf "$INSTALL_DIR" && mv "$STAGE" "$INSTALL_DIR"',
          '  chmod -R a+rX "$INSTALL_DIR" && chmod +x "$INSTALL_DIR/for-all"',
          '  if [ -x "$BIN_LINK" ]; then nohup "$BIN_LINK" >/dev/null 2>&1 & fi',
          'fi',
        ].join('\n');
        const child = spawn('bash', ['-c', script, '_', filePath, installDir, binLink], {
          detached: true,
          stdio: 'ignore',
        });
        child.unref();
        setTimeout(() => quitApp(), 400);
        return { ok: true, message: 'Installing update & restarting For All…' };
      }

      if (/\.AppImage$/i.test(filePath)) {
        const child = spawn(filePath, [], { detached: true, stdio: 'ignore' });
        child.unref();
        setTimeout(() => quitApp(), 400);
        return { ok: true, message: 'Starting updated AppImage…' };
      }

      shell.showItemInFolder(filePath);
      return {
        ok: true,
        message: 'Update downloaded — opened folder so you can install the package.',
      };
    }

    shell.showItemInFolder(filePath);
    return { ok: true, message: 'Update downloaded — opened in folder.' };
  }

  openReleasePage(): void {
    const url = this.state.releaseUrl || `https://github.com/${this.state.repo}/releases/latest`;
    if (/^https:\/\//i.test(url)) {
      shell.openExternal(url).catch(() => {});
    }
  }
}
