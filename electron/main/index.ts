import path from 'path';
import { app, globalShortcut } from 'electron';
import { AppController } from './app-controller';
import { PersistenceStore } from './persistence-store';

// Proper Windows app identity & notification branding ("For All", not "Electron")
app.setName('For All');
app.setAppUserModelId('com.forall.workspace');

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

  if (bootFlags.softwareRendering) {
    app.disableHardwareAcceleration();
  }

  // Linux / ChromeOS Flex Crostini smoothness (native Sommelier Wayland + GPU rasterization)
  if (process.platform === 'linux') {
    app.commandLine.appendSwitch('ozone-platform-hint', 'auto');
    app.commandLine.appendSwitch('enable-features', 'UseOzonePlatform,WaylandWindowDecorations');
    if (!bootFlags.softwareRendering) {
      app.commandLine.appendSwitch('enable-gpu-rasterization');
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
