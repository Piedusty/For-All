import path from 'path';
import { app, globalShortcut } from 'electron';
import { AppController } from './app-controller';
import { isCrostiniLinux, isSmallDevShm, isWaylandSession } from './linux-env';
import { PersistenceStore } from './persistence-store';

// Proper OS app identity & notification branding ("For All", not "Electron")
app.setName('For All');
if (process.platform === 'win32') {
  app.setAppUserModelId('com.forall.workspace');
}
if (process.platform === 'linux' && typeof (app as { setDesktopName?: (n: string) => void }).setDesktopName === 'function') {
  (app as { setDesktopName: (n: string) => void }).setDesktopName('for-all.desktop');
}

// Keep userData path consistent across dev & packaged NSIS builds so sessions/workspaces never reset
const stableUserData = path.join(app.getPath('appData'), 'for-all-electron');
app.setPath('userData', stableUserData);

// Prevent multiple instances competing for the same persisted sessions/state file
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  const preStore = new PersistenceStore();
  const bootFlags = preStore.readBootFlagsSync();

  const softwareMode =
    bootFlags.softwareRendering ||
    process.env.FOR_ALL_SOFTWARE === '1' ||
    process.argv.includes('--disable-gpu');
  if (softwareMode) {
    app.disableHardwareAcceleration();
  }

  // Linux / ChromeOS Flex Crostini reliability & smoothness fixes:
  // - Standard Ubuntu/desktop Wayland sessions default to native Wayland (avoids XWayland GPU crashes & restores bounds accurately)
  // - Crostini defaults to X11/Sommelier-X (Wayland frameless/WebContentsView maximize & transparency are buggy under Sommelier)
  // - Add --disable-dev-shm-usage on Crostini or whenever /dev/shm is missing/small (<256 MB)
  // - Disable Vulkan on Wayland to avoid Chromium wayland_surface_factory incompatibility errors
  if (process.platform === 'linux') {
    const crostini = isCrostiniLinux();
    if (crostini || isSmallDevShm()) {
      app.commandLine.appendSwitch('disable-dev-shm-usage');
    }
    const explicitOzoneArg = process.argv.find((a) => a.startsWith('--ozone-platform='));
    let activeOzone = explicitOzoneArg ? explicitOzoneArg.split('=')[1] : '';
    if (!activeOzone) {
      if (process.env.FOR_ALL_OZONE === 'wayland' || process.env.FOR_ALL_OZONE === 'x11') {
        activeOzone = process.env.FOR_ALL_OZONE;
      } else {
        activeOzone = !crostini && isWaylandSession() ? 'wayland' : 'x11';
      }
      app.commandLine.appendSwitch('ozone-platform', activeOzone);
    }
    if (activeOzone === 'wayland') {
      const existingDisable = app.commandLine.getSwitchValue('disable-features');
      const parts = new Set(existingDisable ? existingDisable.split(',').filter(Boolean) : []);
      parts.add('Vulkan');
      app.commandLine.appendSwitch('disable-features', [...parts].join(','));
    }
    if (!softwareMode) {
      app.commandLine.appendSwitch('ignore-gpu-blocklist');
      app.commandLine.appendSwitch('enable-gpu-rasterization');
      if (crostini && process.env.FOR_ALL_KEEP_GPU_SANDBOX !== '1') {
        app.commandLine.appendSwitch('disable-gpu-sandbox');
      }
    } else {
      app.commandLine.appendSwitch('disable-gpu-compositing');
    }
    if (crostini && !process.argv.includes('--no-sandbox') && process.env.FOR_ALL_KEEP_SANDBOX !== '1') {
      app.commandLine.appendSwitch('no-sandbox');
    }
  }

  // Real Chromium low-end RAM/CPU switches (must be applied before app.whenReady())
  if (bootFlags.lowEndMode) {
    app.commandLine.appendSwitch('enable-low-end-device-mode');
    app.commandLine.appendSwitch('renderer-process-limit', '3');
    app.commandLine.appendSwitch('js-flags', '--max-old-space-size=384');
    app.commandLine.appendSwitch('disable-smooth-scrolling');
    app.commandLine.appendSwitch('disk-cache-size', '52428800'); // 50 MB
    app.commandLine.appendSwitch('media-cache-size', '16777216'); // 16 MB
    app.commandLine.appendSwitch('disable-background-networking');
  }

  let controller: AppController | null = null;

  app.on('second-instance', () => {
    controller?.focusMainWindow();
  });

  app.whenReady().then(() => {
    controller = new AppController(preStore, bootFlags.lowEndMode);
    controller.start();
  });

  app.on('will-quit', () => {
    globalShortcut.unregisterAll();
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') {
      app.quit();
    }
  });
}
