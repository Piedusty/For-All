import fs from 'fs';

let cachedCrostini: boolean | null = null;

/**
 * Detects ChromeOS / ChromeOS Flex Linux container (Crostini + Sommelier).
 */
export function isCrostiniLinux(): boolean {
  if (process.platform !== 'linux') return false;
  if (cachedCrostini !== null) return cachedCrostini;
  try {
    cachedCrostini =
      Boolean(process.env.SOMMELIER_VERSION) ||
      fs.existsSync('/dev/.cros_milestone') ||
      fs.existsSync('/usr/bin/garcon-url-handler');
  } catch {
    cachedCrostini = false;
  }
  return cachedCrostini;
}

export function isWaylandSession(): boolean {
  if (process.platform !== 'linux') return false;
  return (
    process.env.XDG_SESSION_TYPE === 'wayland' ||
    Boolean(process.env.WAYLAND_DISPLAY)
  );
}

export function isWaylandOzone(): boolean {
  if (process.platform !== 'linux') return false;
  if (process.argv.some((a) => a === '--ozone-platform=wayland')) return true;
  if (process.argv.some((a) => a === '--ozone-platform=x11')) return false;
  if (process.env.FOR_ALL_OZONE === 'wayland') return true;
  if (process.env.FOR_ALL_OZONE === 'x11') return false;
  return !isCrostiniLinux() && isWaylandSession();
}

export function isSmallDevShm(minBytes = 256 * 1024 * 1024): boolean {
  if (process.platform !== 'linux') return false;
  try {
    fs.accessSync('/dev/shm', fs.constants.W_OK | fs.constants.X_OK);
    const stat = fs.statfsSync('/dev/shm');
    return stat.bsize * stat.blocks < minBytes;
  } catch {
    return true;
  }
}

/**
 * Reads honest per-process proportional memory (PSS) from /proc/<pid>/smaps_rollup on Linux
 * so shared Chromium libraries are not counted multiple times. Falls back to Private_Clean + Private_Dirty.
 */
export function readLinuxPrivateMemKb(pid: number): number {
  if (process.platform !== 'linux' || !pid || pid <= 0) return 0;
  try {
    const raw = fs.readFileSync(`/proc/${pid}/smaps_rollup`, 'utf-8');
    const pssMatch = raw.match(/^Pss:\s+(\d+)\s+kB/m);
    if (pssMatch) return parseInt(pssMatch[1], 10);
    const privClean = raw.match(/^Private_Clean:\s+(\d+)\s+kB/m);
    const privDirty = raw.match(/^Private_Dirty:\s+(\d+)\s+kB/m);
    if (privClean || privDirty) {
      return (privClean ? parseInt(privClean[1], 10) : 0) + (privDirty ? parseInt(privDirty[1], 10) : 0);
    }
  } catch {
    // process exited or procfs unavailable
  }
  return 0;
}
