import { ChildProcess, execFile, spawn } from 'child_process';
import fs from 'fs';
import http from 'http';
import os from 'os';
import path from 'path';
import { LocalToolsStatus } from '../../shared/types';

export const ANTIGRAVITY_HUB_PORT = 4400;
export const ANTIGRAVITY_HUB_URL = `http://127.0.0.1:${ANTIGRAVITY_HUB_PORT}/`;

function findInPath(binaryName: string): string | null {
  const pathEnv = process.env.PATH || '';
  const sep = process.platform === 'win32' ? ';' : ':';
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', ''] : [''];
  for (const dir of pathEnv.split(sep).filter(Boolean)) {
    for (const ext of exts) {
      const candidate = path.join(dir, binaryName + ext);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // ignore unreadable dir
      }
    }
  }
  return null;
}

function firstExisting(candidates: string[]): string | null {
  for (const p of candidates) {
    if (!p) continue;
    try {
      if (fs.existsSync(p)) return p;
    } catch {
      // ignore
    }
  }
  return null;
}

function sanitizedEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  // Never leak ELECTRON_RUN_AS_NODE into spawned desktop apps (e.g. Antigravity IDE) or terminals
  delete env.ELECTRON_RUN_AS_NODE;
  return env;
}

export function findAntigravityIdeExecutable(): string | null {
  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity IDE', 'Antigravity IDE.exe') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'Antigravity.exe') : '',
          'C:\\Program Files\\Antigravity IDE\\Antigravity IDE.exe',
          'C:\\Program Files\\Antigravity\\Antigravity.exe',
        ]
      : process.platform === 'darwin'
        ? [
            '/Applications/Antigravity IDE.app/Contents/MacOS/Antigravity IDE',
            '/Applications/Antigravity.app/Contents/MacOS/Antigravity',
          ]
        : [
            '/snap/bin/antigravity-ide-snap.antigravity-ide',
            '/snap/bin/antigravity-ide',
            '/snap/bin/antigravity',
            '/usr/bin/antigravity-ide',
            '/usr/bin/antigravity',
            '/usr/local/bin/antigravity-ide',
            '/usr/local/bin/antigravity',
            path.join(home, '.local', 'bin', 'antigravity-ide'),
            path.join(home, '.local', 'bin', 'antigravity'),
          ];
  return firstExisting(candidates) || findInPath('antigravity-ide') || findInPath('antigravity');
}

export function findAntigravityCliExecutable(): string | null {
  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [
          path.join(home, '.gemini', 'bin', 'agy.exe'),
          path.join(home, '.antigravity', 'bin', 'agy.exe'),
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'agy', 'agy.exe') : '',
          process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'Programs', 'agy', 'agy.exe') : '',
          path.join(home, '.local', 'bin', 'agy.exe'),
        ]
      : [
          path.join(home, '.gemini', 'bin', 'agy'),
          path.join(home, '.local', 'bin', 'agy'),
          path.join(home, '.antigravity', 'bin', 'agy'),
          '/usr/local/bin/agy',
          '/usr/bin/agy',
          '/snap/bin/agy',
        ];
  return firstExisting(candidates) || findInPath('agy');
}

export function findCodexCliExecutable(): string | null {
  const home = os.homedir();
  const candidates =
    process.platform === 'win32'
      ? [
          process.env.APPDATA ? path.join(process.env.APPDATA, 'npm', 'codex.cmd') : '',
          path.join(home, '.local', 'bin', 'codex.exe'),
        ]
      : [
          path.join(home, '.local', 'bin', 'codex'),
          path.join(home, '.npm-global', 'bin', 'codex'),
          path.join(home, '.local', 'opt', 'node', 'bin', 'codex'),
          '/usr/local/bin/codex',
          '/usr/bin/codex',
        ];
  return firstExisting(candidates) || findInPath('codex');
}

export function checkHttpAlive(url: string, timeoutMs = 600): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const req = http.get(url, { timeout: timeoutMs }, (res) => {
        res.resume();
        resolve((res.statusCode ?? 0) >= 100 && (res.statusCode ?? 0) < 600);
      });
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
      req.on('error', () => resolve(false));
    } catch {
      resolve(false);
    }
  });
}

function stripAnsi(raw: string): string {
  return raw.replace(/\x1b\[[0-9;]*[A-Za-z]/g, '');
}

function quoteWinCmdArg(arg: string): string {
  const clean = String(arg).replace(/[\r\n"]/g, '');
  return `"${clean}"`;
}

function spawnInTerminal(title: string, cwd: string, executable: string, args: string[] = []): { ok: boolean; error?: string } {
  const safeCwd = cwd && fs.existsSync(cwd) ? cwd : os.homedir();
  const env = sanitizedEnv();
  try {
    if (process.platform === 'win32') {
      // Use /d /s /c with windowsVerbatimArguments so cmd.exe never strips outer quotes when BOTH cwd and exe have spaces.
      const tail = [executable, ...args].map(quoteWinCmdArg).join(' ');
      const cmdLine = `start ${quoteWinCmdArg(title)} /D ${quoteWinCmdArg(safeCwd)} ${tail}`;
      const child = spawn('cmd.exe', ['/d', '/s', '/c', `"${cmdLine}"`], {
        detached: true,
        stdio: 'ignore',
        windowsVerbatimArguments: true,
        env,
      });
      child.unref();
      return { ok: true };
    }
    if (process.platform === 'darwin') {
      const cmdStr = [executable, ...args].map((a) => `'${a.replace(/'/g, "'\\''")}'`).join(' ');
      const script = `tell application "Terminal" to do script "cd '${safeCwd.replace(/'/g, "'\\''")}' && ${cmdStr}"`;
      const child = spawn('osascript', ['-e', script], { detached: true, stdio: 'ignore', env });
      child.unref();
      return { ok: true };
    }

    const ptyxis = findInPath('ptyxis');
    if (ptyxis) {
      const child = spawn(ptyxis, ['--new-window', '-d', safeCwd, '-T', title, '--', executable, ...args], {
        detached: true,
        stdio: 'ignore',
        env,
      });
      child.unref();
      return { ok: true };
    }
    const gnomeTerm = findInPath('gnome-terminal');
    if (gnomeTerm) {
      const child = spawn(gnomeTerm, [`--working-directory=${safeCwd}`, `--title=${title}`, '--', executable, ...args], {
        detached: true,
        stdio: 'ignore',
        env,
      });
      child.unref();
      return { ok: true };
    }
    const konsole = findInPath('konsole');
    if (konsole) {
      const child = spawn(konsole, ['--workdir', safeCwd, '-e', executable, ...args], {
        detached: true,
        stdio: 'ignore',
        env,
      });
      child.unref();
      return { ok: true };
    }
    const xterm = findInPath('x-terminal-emulator') || findInPath('xterm');
    if (xterm) {
      const child = spawn(xterm, ['-e', executable, ...args], {
        cwd: safeCwd,
        detached: true,
        stdio: 'ignore',
        env,
      });
      child.unref();
      return { ok: true };
    }
    return { ok: false, error: 'No terminal emulator found on this system.' };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}

export class LocalIntegrations {
  private hubProc: ChildProcess | null = null;
  private hubUrl: string = ANTIGRAVITY_HUB_URL;

  async getStatus(): Promise<LocalToolsStatus> {
    const running = await checkHttpAlive(ANTIGRAVITY_HUB_URL, 500);
    return {
      antigravityIdePath: findAntigravityIdeExecutable(),
      antigravityCliPath: findAntigravityCliExecutable(),
      antigravityHubRunning: running,
      antigravityHubUrl: running ? this.hubUrl : ANTIGRAVITY_HUB_URL,
      hubManagedByApp: Boolean(this.hubProc && !this.hubProc.killed && this.hubProc.exitCode === null),
      codexCliPath: findCodexCliExecutable(),
    };
  }

  launchAntigravityIde(folderPath?: string): { ok: boolean; error?: string } {
    const exe = findAntigravityIdeExecutable();
    if (!exe) {
      return { ok: false, error: 'Antigravity IDE is not installed on this machine.' };
    }
    try {
      const args = folderPath && fs.existsSync(folderPath) ? [folderPath] : [];
      const child = spawn(exe, args, {
        detached: true,
        stdio: 'ignore',
        env: sanitizedEnv(),
      });
      child.on('error', () => {
        // handled gracefully; caller already receives immediate launch result
      });
      child.unref();
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  async startAntigravityHub(folderPath?: string): Promise<{ ok: boolean; url?: string; error?: string }> {
    if (await checkHttpAlive(ANTIGRAVITY_HUB_URL, 500)) {
      return { ok: true, url: this.hubUrl };
    }
    const cli = findAntigravityCliExecutable();
    if (!cli) {
      return { ok: false, error: 'Antigravity CLI (agy) is not installed.' };
    }
    const safeCwd = folderPath && fs.existsSync(folderPath) ? folderPath : os.homedir();
    try {
      if (!this.hubProc || this.hubProc.exitCode !== null) {
        this.hubUrl = ANTIGRAVITY_HUB_URL;
        const isWinCmd = process.platform === 'win32' && /\.(cmd|bat)$/i.test(cli);
        const proc = isWinCmd
          ? spawn('cmd.exe', ['/d', '/s', '/c', `"${quoteWinCmdArg(cli)} --hub"`], {
              cwd: safeCwd,
              env: sanitizedEnv(),
              stdio: ['ignore', 'pipe', 'pipe'],
              windowsVerbatimArguments: true,
            })
          : spawn(cli, ['--hub'], {
              cwd: safeCwd,
              env: sanitizedEnv(),
              stdio: ['ignore', 'pipe', 'pipe'],
            });
        this.hubProc = proc;
        let outBuf = '';
        const captureTokenUrl = (chunk: Buffer) => {
          outBuf += stripAnsi(chunk.toString('utf-8'));
          if (outBuf.length > 16_384) outBuf = outBuf.slice(-8_192);
          const m = outBuf.match(/https?:\/\/(?:localhost|127\.0\.0\.1):4400\/#t=[A-Za-z0-9_-]+/);
          if (m) {
            this.hubUrl = m[0];
          }
        };
        proc.stdout?.on('data', captureTokenUrl);
        proc.stderr?.on('data', captureTokenUrl);
        proc.on('exit', () => {
          if (this.hubProc === proc) {
            this.hubProc = null;
            this.hubUrl = ANTIGRAVITY_HUB_URL;
          }
        });
        proc.on('error', () => {
          if (this.hubProc === proc) {
            this.hubProc = null;
            this.hubUrl = ANTIGRAVITY_HUB_URL;
          }
        });
      }

      const deadline = Date.now() + 12_000;
      while (Date.now() < deadline) {
        const alive = await checkHttpAlive(ANTIGRAVITY_HUB_URL, 400);
        // Wait briefly after HTTP comes up so stdout delivers the #t= sign-in token URL
        if (alive && this.hubUrl.includes('#t=')) {
          return { ok: true, url: this.hubUrl };
        }
        if (alive && Date.now() > deadline - 9_000) {
          return { ok: true, url: this.hubUrl };
        }
        if (!this.hubProc || this.hubProc.exitCode !== null) {
          break;
        }
        await new Promise((r) => setTimeout(r, 250));
      }
      return {
        ok: false,
        error: 'agy --hub did not respond on http://127.0.0.1:4400 within 12s. Run "agy login" in a terminal first if not signed in.',
      };
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : String(err) };
    }
  }

  stopAntigravityHub(): void {
    const proc = this.hubProc;
    if (proc && proc.exitCode === null) {
      if (process.platform === 'win32' && proc.pid) {
        execFile('taskkill', ['/PID', String(proc.pid), '/T', '/F'], { windowsHide: true }, () => {
          // ignore if process already exited
        });
      } else {
        try {
          proc.kill('SIGTERM');
        } catch {
          // ignore
        }
      }
    }
    this.hubProc = null;
    this.hubUrl = ANTIGRAVITY_HUB_URL;
  }

  launchCodexCli(folderPath?: string): { ok: boolean; error?: string } {
    const cli = findCodexCliExecutable();
    if (!cli) {
      return { ok: false, error: 'Codex CLI (codex) is not installed.' };
    }
    return spawnInTerminal('OpenAI Codex CLI', folderPath || os.homedir(), cli);
  }

  dispose(): void {
    this.stopAntigravityHub();
  }
}
