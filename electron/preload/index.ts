import { contextBridge, ipcRenderer, webUtils } from 'electron';
import type {
  AppSettings,
  AppState,
  CustomSite,
  DividerId,
  ForAllBridge,
  LayoutMode,
  OverlayPayload,
  PromptItem,
  Rect,
  SplitRatios,
} from '../../shared/types';

const bridge: ForAllBridge = {
  getState: () => ipcRenderer.invoke('state:get'),
  onStateChanged: (cb: (state: AppState) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, state: AppState) => cb(state);
    ipcRenderer.on('state:changed', listener);
    return () => ipcRenderer.removeListener('state:changed', listener);
  },
  // Window controls
  minimizeWindow: () => ipcRenderer.invoke('window:minimize'),
  toggleMaximizeWindow: () => ipcRenderer.invoke('window:toggleMaximize'),
  closeWindow: () => ipcRenderer.invoke('window:close'),
  // Tabs & Workspaces
  activateTopTab: (tabId: string) => ipcRenderer.invoke('tab:activate', tabId),
  closeTopTab: (tabId: string) => ipcRenderer.invoke('tab:close', tabId),
  reorderTopTabs: (fromIndex: number, toIndex: number) =>
    ipcRenderer.invoke('tab:reorder', fromIndex, toIndex),
  createAiTab: (providerId, opts) => ipcRenderer.invoke('tab:createAi', providerId, opts),
  createWebTab: (url: string, title?: string) => ipcRenderer.invoke('tab:createWeb', url, title),
  createWorkspace: (opts) => ipcRenderer.invoke('workspace:create', opts),
  switchModeQuick: (target: 'single' | LayoutMode) => ipcRenderer.invoke('mode:switchQuick', target),
  setWorkspaceLayout: (workspaceId: string, layout: LayoutMode) =>
    ipcRenderer.invoke('workspace:setLayout', workspaceId, layout),
  renameWorkspace: (workspaceId: string, name: string) =>
    ipcRenderer.invoke('workspace:rename', workspaceId, name),
  assignSlot: (workspaceId: string, slotIndex: number, instanceId: string | null) =>
    ipcRenderer.invoke('workspace:assignSlot', workspaceId, slotIndex, instanceId),
  swapSlots: (workspaceId: string, slotA: number, slotB: number) =>
    ipcRenderer.invoke('workspace:swapSlots', workspaceId, slotA, slotB),
  promoteInstanceToSingle: (instanceId: string) =>
    ipcRenderer.invoke('workspace:promoteSingle', instanceId),
  saveWorkspacePreset: (workspaceId: string, name: string, pinnedPrompt?: string) =>
    ipcRenderer.invoke('preset:save', workspaceId, name, pinnedPrompt),
  renameWorkspacePreset: (presetId: string, name: string) =>
    ipcRenderer.invoke('preset:rename', presetId, name),
  deleteWorkspacePreset: (presetId: string) => ipcRenderer.invoke('preset:delete', presetId),
  toggleWorkspaceLock: (workspaceId: string) =>
    ipcRenderer.invoke('workspace:toggleLock', workspaceId),
  exportConfig: () => ipcRenderer.invoke('config:export'),
  importConfig: () => ipcRenderer.invoke('config:import'),
  // Instance lifecycle & navigation
  closeInstance: (instanceId: string) => ipcRenderer.invoke('instance:close', instanceId),
  hibernateInstance: (instanceId: string) => ipcRenderer.invoke('instance:hibernate', instanceId),
  hibernateHiddenInstances: () => ipcRenderer.invoke('instance:hibernateHidden'),
  wakeInstance: (instanceId: string) => ipcRenderer.invoke('instance:wake', instanceId),
  duplicateInstance: (instanceId: string, separateAccount?: boolean) =>
    ipcRenderer.invoke('instance:duplicate', instanceId, separateAccount),
  focusInstance: (instanceId: string) => ipcRenderer.invoke('instance:focus', instanceId),
  navAction: (instanceId, action) => ipcRenderer.invoke('nav:action', instanceId, action),
  navigateToUrl: (instanceId: string, url: string) =>
    ipcRenderer.invoke('nav:go', instanceId, url),
  findInPage: (instanceId: string, text: string, forward?: boolean) =>
    ipcRenderer.invoke('nav:find', instanceId, text, forward),
  stopFindInPage: (instanceId: string) => ipcRenderer.invoke('nav:stopFind', instanceId),
  toggleFindBar: (open?: boolean) => ipcRenderer.invoke('nav:toggleFindBar', open),
  toggleTabBar: (collapsed?: boolean) => ipcRenderer.invoke('tabBar:toggle', collapsed),
  openInChrome: (url: string) => ipcRenderer.invoke('external:chrome', url),
  openInSystemBrowser: (url: string) => ipcRenderer.invoke('external:system', url),
  dismissGoogleNotice: (instanceId: string) =>
    ipcRenderer.invoke('instance:dismissGoogleNotice', instanceId),
  dismissToast: () => ipcRenderer.invoke('toast:dismiss'),
  // Dividers
  startDividerDrag: (dividerId: DividerId, cursor: string) =>
    ipcRenderer.send('layout:dragStart', dividerId, cursor),
  moveDividerDrag: (localX: number, localY: number) =>
    ipcRenderer.send('layout:dragMove', localX, localY),
  finishDividerDrag: () => ipcRenderer.send('layout:dragEnd'),
  resetDivider: (workspaceId: string, dividerId: DividerId) =>
    ipcRenderer.invoke('layout:resetDivider', workspaceId, dividerId),
  // Overlay
  openOverlay: (payload: OverlayPayload) => ipcRenderer.invoke('overlay:open', payload),
  closeOverlay: () => ipcRenderer.invoke('overlay:close'),
  // Prompts & Broadcast
  toggleBroadcastBar: (open?: boolean) => ipcRenderer.invoke('broadcast:toggle', open),
  setBroadcastTargets: (ids: string[]) => ipcRenderer.invoke('broadcast:targets', ids),
  copyPrompt: (text: string) => ipcRenderer.invoke('prompt:copy', text),
  pastePromptToActive: (text: string) => ipcRenderer.invoke('prompt:pasteActive', text),
  broadcastPaste: (text: string, targetIds: string[], autoSend?: boolean) =>
    ipcRenderer.invoke('prompt:broadcastPaste', text, targetIds, autoSend),
  sendToOptimizerAi: (metaPrompt: string, providerId: string) =>
    ipcRenderer.invoke('optimizer:sendToAi', metaPrompt, providerId),
  setHotkeyRecording: (active: boolean) => ipcRenderer.send('hotkeys:recording', active),
  saveCustomPrompt: (prompt: Omit<PromptItem, 'id' | 'builtin'> & { id?: string }) =>
    ipcRenderer.invoke('prompt:save', prompt),
  deleteCustomPrompt: (promptId: string) => ipcRenderer.invoke('prompt:delete', promptId),
  // Snip
  startSnip: () => ipcRenderer.invoke('snip:start'),
  getSnipFrame: () => ipcRenderer.invoke('snip:getFrame'),
  onSnipFrame: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, frame: { dataUrl: string; width: number; height: number }) =>
      cb(frame);
    ipcRenderer.on('snip:frame', listener);
    return () => ipcRenderer.removeListener('snip:frame', listener);
  },
  commitSnip: (crop: Rect, action: 'copy' | 'paste' | 'save', annotatedDataUrl?: string) =>
    ipcRenderer.invoke('snip:commit', crop, action, annotatedDataUrl),
  cancelSnip: () => ipcRenderer.invoke('snip:cancel'),
  pasteSnipHistoryItem: (id: string, pasteNow?: boolean) =>
    ipcRenderer.invoke('history:pasteSnip', id, pasteNow),
  saveSnipHistoryItem: (id: string) => ipcRenderer.invoke('history:saveSnip', id),
  deleteSnipHistoryItem: (id: string) => ipcRenderer.invoke('history:deleteSnip', id),
  clearSnipHistory: () => ipcRenderer.invoke('history:clearSnips'),
  // File Container / Vault
  uploadVaultFiles: () => ipcRenderer.invoke('vault:upload'),
  addVaultFilePaths: (paths: string[]) => ipcRenderer.invoke('vault:addPaths', paths),
  updateVaultFileTags: (id: string, tags: string) => ipcRenderer.invoke('vault:updateTags', id, tags),
  pasteVaultFile: (id: string, mode: 'file' | 'text', targetProviderId?: string) =>
    ipcRenderer.invoke('vault:paste', id, mode, targetProviderId),
  revealVaultFile: (id: string) => ipcRenderer.invoke('vault:reveal', id),
  copyVaultFilePath: (id: string) => ipcRenderer.invoke('vault:copyPath', id),
  openVaultFolder: () => ipcRenderer.invoke('vault:openFolder'),
  readVaultPreview: (id: string) => ipcRenderer.invoke('vault:readPreview', id),
  openVaultFileExternal: (id: string) => ipcRenderer.invoke('vault:openExternal', id),
  deleteVaultFile: (id: string) => ipcRenderer.invoke('vault:delete', id),
  getPathForFile: (file: File) => {
    try {
      return webUtils.getPathForFile(file) || '';
    } catch {
      return '';
    }
  },
  addScratchpadCard: (card) => ipcRenderer.invoke('scratchpad:add', card),
  captureClipboardToScratchpad: () => ipcRenderer.invoke('scratchpad:captureClipboard'),
  deleteScratchpadCard: (id: string) => ipcRenderer.invoke('scratchpad:delete', id),
  updateScratchpadNotes: (text: string) => ipcRenderer.invoke('scratchpad:notes', text),
  synthesizeScratchpad: (providerId: string, cardIds?: string[]) =>
    ipcRenderer.invoke('scratchpad:synthesize', providerId, cardIds),
  exportScratchpadMarkdown: () => ipcRenderer.invoke('scratchpad:exportMarkdown'),
  toggleSyncScroll: (active?: boolean) => ipcRenderer.invoke('workspace:toggleSyncScroll', active),
  toggleMiniMode: (enabled?: boolean) => ipcRenderer.invoke('window:toggleMiniMode', enabled),
  toggleDarkCss: (instanceId: string) => ipcRenderer.invoke('instance:toggleDarkCss', instanceId),
  runLocalBackupNow: () => ipcRenderer.invoke('backup:runNow'),
  openBackupsFolder: () => ipcRenderer.invoke('backup:openFolder'),
  checkForUpdates: (repoOverride?: string) => ipcRenderer.invoke('update:check', repoOverride),
  downloadUpdate: () => ipcRenderer.invoke('update:download'),
  installUpdate: () => ipcRenderer.invoke('update:install'),
  openReleasePage: () => ipcRenderer.invoke('update:openRelease'),
  onUpdateChanged: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: Parameters<typeof cb>[0]) => cb(snap);
    ipcRenderer.on('update:changed', listener);
    return () => ipcRenderer.removeListener('update:changed', listener);
  },
  optimizeMemoryNow: () => ipcRenderer.invoke('memory:optimizeNow'),
  // Custom Sites & Settings
  saveCustomSite: (site: Omit<CustomSite, 'id' | 'category'> & { id?: string }) =>
    ipcRenderer.invoke('site:save', site),
  deleteCustomSite: (siteId: string) => ipcRenderer.invoke('site:delete', siteId),
  updateSettings: (patch: Partial<AppSettings>) => ipcRenderer.invoke('settings:update', patch),
  clearPartitionData: (instanceId: string) =>
    ipcRenderer.invoke('instance:clearPartition', instanceId),
  relaunchApp: () => ipcRenderer.invoke('app:relaunch'),
  // Local coding agents (Antigravity IDE, agy --hub, Codex CLI)
  getLocalToolsStatus: () => ipcRenderer.invoke('tools:status'),
  launchAntigravityIde: (chooseFolder?: boolean) =>
    ipcRenderer.invoke('tools:launchAntigravityIde', chooseFolder),
  startAntigravityHub: (opts?: { chooseFolder?: boolean; openTab?: boolean }) =>
    ipcRenderer.invoke('tools:startAntigravityHub', opts),
  stopAntigravityHub: () => ipcRenderer.invoke('tools:stopAntigravityHub'),
  launchCodexCli: (chooseFolder?: boolean) =>
    ipcRenderer.invoke('tools:launchCodexCli', chooseFolder),
  // Size & live ratios sync
  getContentSize: () => ipcRenderer.invoke('window:getContentSize'),
  onContentResized: (cb: (size: { width: number; height: number }) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, size: { width: number; height: number }) =>
      cb(size);
    ipcRenderer.on('window:resized', listener);
    return () => ipcRenderer.removeListener('window:resized', listener);
  },
  onLiveRatios: (cb: (payload: { workspaceId: string; ratios: SplitRatios }) => void) => {
    const listener = (
      _e: Electron.IpcRendererEvent,
      payload: { workspaceId: string; ratios: SplitRatios }
    ) => cb(payload);
    ipcRenderer.on('layout:liveRatios', listener);
    return () => ipcRenderer.removeListener('layout:liveRatios', listener);
  },
  onMemoryUpdated: (cb) => {
    const listener = (_e: Electron.IpcRendererEvent, snap: Parameters<typeof cb>[0]) => cb(snap);
    ipcRenderer.on('memory:updated', listener);
    return () => ipcRenderer.removeListener('memory:updated', listener);
  },
};

contextBridge.exposeInMainWorld('forAll', bridge);
