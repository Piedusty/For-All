import type { HotkeyMap } from './hotkeys';
import type { OptimizerMode } from './optimizer';
import type { ThemeAppearance, ThemeVariant } from './themes';

export type LayoutMode = 'dual' | 'triple-cols' | 'triple-main-right' | 'quad';

export type ToolbarToolId =
  | 'optimizer'
  | 'scratchpad'
  | 'history'
  | 'prompts'
  | 'snip'
  | 'vault'
  | 'commandPalette'
  | 'quickTheme'
  | 'miniCompanion';

export type ThemeId = ThemeVariant;
export type { ThemeAppearance, ThemeVariant, HotkeyMap, OptimizerMode };

export type AuthNoteKind = 'email-ok' | 'google-blocked' | 'microsoft' | 'web' | 'local-hub';

export interface LocalToolsStatus {
  antigravityIdePath: string | null;
  antigravityCliPath: string | null;
  antigravityHubRunning: boolean;
  antigravityHubUrl: string;
  hubManagedByApp: boolean;
  codexCliPath: string | null;
}

export interface ProviderDef {
  id: string;
  name: string;
  company: string;
  tagline: string;
  webUrl: string;
  accent: string;
  category: 'General' | 'Reasoning' | 'Research' | 'Coding' | 'Custom';
  authNote: AuthNoteKind;
  authHint: string;
  featured: boolean;
  isCustom?: boolean;
}

export interface CustomSite {
  id: string;
  name: string;
  url: string;
  accent: string;
  category: 'Custom';
}

export interface AiInstance {
  id: string;
  providerId: string;
  name: string;
  partition: string;
  accountLabel?: string;
  url: string;
  lastTitle: string;
  faviconUrl?: string;
  accent: string;
  zoomFactor: number;
  hibernated: boolean;
  isLoading: boolean;
  audioPlaying: boolean;
  muted: boolean;
  canGoBack: boolean;
  canGoForward: boolean;
  lastActiveAt: number;
  googleLoginBlocked?: boolean;
  darkCss?: boolean;
  memoryMb?: number;
}

export interface SplitRatios {
  dual: { x: number };
  'triple-cols': { x1: number; x2: number };
  'triple-main-right': { x: number; yRight: number };
  quad: { x: number; y: number };
}

export interface SingleTopTab {
  id: string;
  kind: 'single';
  instanceId: string;
}

export interface WorkspaceTopTab {
  id: string;
  kind: 'workspace';
  name: string;
  layout: LayoutMode;
  slotInstanceIds: (string | null)[];
  ratios: SplitRatios;
  locked?: boolean;
}

export interface SnipHistoryItem {
  id: string;
  createdAt: number;
  width: number;
  height: number;
  /** File path under userData/snip-history (full PNG) */
  filePath: string;
  /** Small JPEG/PNG dataURL preview for instant display */
  thumbDataUrl: string;
}

export type VaultFileCategory = 'image' | 'doc' | 'code' | 'other';

export interface VaultFileItem {
  id: string;
  originalName: string;
  storedName: string;
  filePath: string;
  ext: string;
  sizeBytes: number;
  category: VaultFileCategory;
  tags?: string;
  createdAt: number;
}

export interface VaultPreviewData {
  kind: 'image' | 'pdf' | 'text' | 'binary';
  dataUrl?: string;
  fileUrl?: string;
  text?: string;
  truncated?: boolean;
  mime?: string;
}

export interface ScratchpadCard {
  id: string;
  title: string;
  sourceAi: string;
  accent: string;
  content: string;
  createdAt: number;
}

export type TopTab = SingleTopTab | WorkspaceTopTab;

export interface SavedWorkspacePreset {
  id: string;
  name: string;
  layout: LayoutMode;
  providerIds: (string | null)[];
  ratios: SplitRatios;
  zoomFactors?: Record<string, number>;
  pinnedPrompt?: string;
}

export interface PromptItem {
  id: string;
  title: string;
  category: string;
  template: string;
  description: string;
  builtin?: boolean;
}

export interface AppSettings {
  theme: ThemeVariant;
  themeAppearance: ThemeAppearance;
  defaultTripleLayout: 'triple-cols' | 'triple-main-right';
  hibernateAfterMinutes: number; // 0 = disabled
  softwareRendering: boolean;
  showMemoryPill: boolean;
  openExternalLinksInTab: boolean;
  confirmCloseWorkspace: boolean;
  animations: boolean;
  animationsMode?: 'on' | 'system' | 'off';
  lowEndMode: boolean;
  lowEndEngineFlagsApplied?: boolean;
  globalSnipHotkey: boolean;
  minimizeToTray: boolean;
  hotkeys: HotkeyMap;
  optimizerProviderId: string;
  optimizerMode: OptimizerMode;
  optimizerCustomRule: string;
  toolbarPinnedIds: ToolbarToolId[];
  neverHibernateProviderIds: string[];
  broadcastAutoSend: boolean;
  promptVars: Record<string, string>;
  autoBackupEnabled: boolean;
  autoCheckUpdates: boolean;
  updateRepo: string;
}

export type UpdateStatus =
  | 'idle'
  | 'checking'
  | 'up-to-date'
  | 'available'
  | 'downloading'
  | 'ready'
  | 'error';

export interface UpdateState {
  status: UpdateStatus;
  currentVersion: string;
  repo: string;
  installMethod?: 'snap' | 'appimage' | 'tar' | 'deb' | 'nsis' | 'unknown';
  latestVersion?: string;
  releaseName?: string;
  releaseNotes?: string;
  releaseUrl?: string;
  publishedAt?: string;
  assetName?: string;
  assetSizeBytes?: number;
  assetDownloadUrl?: string;
  downloadProgress: number;
  downloadedPath?: string;
  lastCheckedAt?: number;
  error?: string;
}

export type DividerId =
  | 'dual-x'
  | 'triple-x1'
  | 'triple-x2'
  | 'triple-main-x'
  | 'triple-right-y'
  | 'quad-x'
  | 'quad-y'
  | 'quad-cross';

export type OverlayMode =
  | 'none'
  | 'drag-shield'
  | 'launcher'
  | 'command-palette'
  | 'prompts'
  | 'optimizer'
  | 'history'
  | 'scratchpad'
  | 'settings'
  | 'slot-picker'
  | 'overflow-capsule'
  | 'vault'
  | 'snip';

export interface OverlayPayload {
  mode: OverlayMode;
  cursor?: string;
  slotIndex?: number;
  workspaceId?: string;
  snipDataUrl?: string;
  snipWidth?: number;
  snipHeight?: number;
  anchorRight?: number;
  anchorTop?: number;
  initialText?: string;
  capsuleTab?: 'tools' | 'themes';
  settingsTab?: 'appearance' | 'performance' | 'hotkeys' | 'optimizer' | 'workspaces' | 'updates';
}

export interface MemorySnapshot {
  totalAppMb: number;
  privateTotalMb: number;
  shellMb: number;
  byInstanceId: Record<string, number>;
  updatedAt: number;
}

export interface ToastNotice {
  id: string;
  message: string;
  tone: 'info' | 'success' | 'warning';
  actionLabel?: string;
  actionUrl?: string;
}

export interface AppState {
  instances: AiInstance[];
  topTabs: TopTab[];
  activeTopTabId: string | null;
  focusedInstanceId: string | null;
  presets: SavedWorkspacePreset[];
  customSites: CustomSite[];
  customPrompts: PromptItem[];
  recentPrompts: string[];
  snipHistory: SnipHistoryItem[];
  vaultFiles: VaultFileItem[];
  scratchpadCards: ScratchpadCard[];
  scratchpadNotes: string;
  settings: AppSettings;
  systemPrefersDark: boolean;
  broadcastOpen: boolean;
  broadcastTargets: string[];
  isMaximized: boolean;
  overlay: OverlayPayload;
  memory: MemorySnapshot;
  toast: ToastNotice | null;
  chromeAvailable: boolean;
  findBarOpen: boolean;
  tabBarCollapsed: boolean;
  globalSnipRegistered: boolean;
  lowEndActiveAtBoot: boolean;
  useSystemFrame: boolean;
  traySupported: boolean;
  isCrostini: boolean;
  syncScrollActive: boolean;
  miniMode: boolean;
  lastBackupAt?: number;
  backupCount?: number;
  update: UpdateState;
}

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface ComputedSlot {
  index: number;
  outerRect: Rect;
  headerRect: Rect;
  webRect: Rect;
}

export interface ComputedDivider {
  id: DividerId;
  axis: 'x' | 'y' | 'xy';
  rect: Rect;
  cursor: 'col-resize' | 'row-resize' | 'move';
}

export interface ComputedWorkspaceLayout {
  slots: ComputedSlot[];
  dividers: ComputedDivider[];
}

export interface ForAllBridge {
  getState: () => Promise<AppState>;
  onStateChanged: (cb: (state: AppState) => void) => () => void;
  // Window controls
  minimizeWindow: () => Promise<void>;
  toggleMaximizeWindow: () => Promise<void>;
  closeWindow: () => Promise<void>;
  // Tabs & Workspaces
  activateTopTab: (tabId: string) => Promise<void>;
  closeTopTab: (tabId: string) => Promise<void>;
  reorderTopTabs: (fromIndex: number, toIndex: number) => Promise<void>;
  createAiTab: (providerId: string, opts?: { accountLabel?: string; separateAccount?: boolean; assignWorkspaceSlot?: { workspaceId: string; slotIndex: number }; url?: string; name?: string }) => Promise<string | null>;
  createWebTab: (url: string, title?: string) => Promise<string | null>;
  createWorkspace: (opts?: { name?: string; layout?: LayoutMode; slotInstanceIds?: (string | null)[]; presetId?: string }) => Promise<string>;
  switchModeQuick: (target: 'single' | LayoutMode) => Promise<void>;
  setWorkspaceLayout: (workspaceId: string, layout: LayoutMode) => Promise<void>;
  renameWorkspace: (workspaceId: string, name: string) => Promise<void>;
  assignSlot: (workspaceId: string, slotIndex: number, instanceId: string | null) => Promise<void>;
  swapSlots: (workspaceId: string, slotA: number, slotB: number) => Promise<void>;
  promoteInstanceToSingle: (instanceId: string) => Promise<void>;
  saveWorkspacePreset: (workspaceId: string, name: string, pinnedPrompt?: string) => Promise<void>;
  renameWorkspacePreset: (presetId: string, name: string) => Promise<void>;
  deleteWorkspacePreset: (presetId: string) => Promise<void>;
  toggleWorkspaceLock: (workspaceId: string) => Promise<void>;
  exportConfig: () => Promise<{ ok: boolean; path?: string }>;
  importConfig: () => Promise<{ ok: boolean; error?: string }>;
  // Instance lifecycle & navigation
  closeInstance: (instanceId: string) => Promise<void>;
  hibernateInstance: (instanceId: string) => Promise<void>;
  hibernateHiddenInstances: () => Promise<number>;
  wakeInstance: (instanceId: string) => Promise<void>;
  duplicateInstance: (instanceId: string, separateAccount?: boolean) => Promise<string | null>;
  focusInstance: (instanceId: string) => Promise<void>;
  navAction: (instanceId: string, action: 'back' | 'forward' | 'reload' | 'stop' | 'home' | 'zoomIn' | 'zoomOut' | 'zoomReset' | 'toggleMute') => Promise<void>;
  navigateToUrl: (instanceId: string, url: string) => Promise<void>;
  findInPage: (instanceId: string, text: string, forward?: boolean) => Promise<void>;
  stopFindInPage: (instanceId: string) => Promise<void>;
  toggleFindBar: (open?: boolean) => Promise<void>;
  toggleTabBar: (collapsed?: boolean) => Promise<void>;
  openInChrome: (url: string) => Promise<void>;
  openInSystemBrowser: (url: string) => Promise<void>;
  dismissGoogleNotice: (instanceId: string) => Promise<void>;
  dismissToast: () => Promise<void>;
  // Dividers
  startDividerDrag: (dividerId: DividerId, cursor: string) => void;
  moveDividerDrag: (localX: number, localY: number) => void;
  finishDividerDrag: () => void;
  resetDivider: (workspaceId: string, dividerId: DividerId) => Promise<void>;
  // Overlay
  openOverlay: (payload: OverlayPayload) => Promise<void>;
  closeOverlay: () => Promise<void>;
  // Prompts & Broadcast
  toggleBroadcastBar: (open?: boolean) => Promise<void>;
  setBroadcastTargets: (ids: string[]) => Promise<void>;
  copyPrompt: (text: string) => Promise<void>;
  pastePromptToActive: (text: string) => Promise<void>;
  broadcastPaste: (text: string, targetIds: string[], autoSend?: boolean) => Promise<{ pastedCount: number; skippedCount?: number }>;
  sendToOptimizerAi: (metaPrompt: string, providerId: string) => Promise<void>;
  setHotkeyRecording: (active: boolean) => void;
  saveCustomPrompt: (prompt: Omit<PromptItem, 'id' | 'builtin'> & { id?: string }) => Promise<void>;
  deleteCustomPrompt: (promptId: string) => Promise<void>;
  // Snip
  startSnip: () => Promise<void>;
  getSnipFrame: () => Promise<{ dataUrl: string; width: number; height: number } | null>;
  onSnipFrame: (cb: (frame: { dataUrl: string; width: number; height: number }) => void) => () => void;
  commitSnip: (crop: Rect, action: 'copy' | 'paste' | 'save', annotatedDataUrl?: string) => Promise<{ ok: boolean; path?: string }>;
  cancelSnip: () => Promise<void>;
  // Clip & Snip History
  pasteSnipHistoryItem: (id: string, pasteNow?: boolean) => Promise<void>;
  saveSnipHistoryItem: (id: string) => Promise<{ ok: boolean; path?: string }>;
  deleteSnipHistoryItem: (id: string) => Promise<void>;
  clearSnipHistory: () => Promise<void>;
  // File Container / Vault
  uploadVaultFiles: () => Promise<{ ok: boolean; count: number }>;
  addVaultFilePaths: (paths: string[]) => Promise<{ ok: boolean; count: number }>;
  updateVaultFileTags: (id: string, tags: string) => Promise<void>;
  pasteVaultFile: (id: string, mode: 'file' | 'text', targetProviderId?: string) => Promise<{ ok: boolean }>;
  revealVaultFile: (id: string) => Promise<void>;
  copyVaultFilePath: (id: string) => Promise<void>;
  openVaultFolder: () => Promise<void>;
  readVaultPreview: (id: string) => Promise<VaultPreviewData | null>;
  openVaultFileExternal: (id: string) => Promise<void>;
  deleteVaultFile: (id: string) => Promise<void>;
  getPathForFile: (file: File) => string;
  // Cross-AI Scratchpad
  addScratchpadCard: (card: Omit<ScratchpadCard, 'id' | 'createdAt'>) => Promise<void>;
  captureClipboardToScratchpad: () => Promise<boolean>;
  deleteScratchpadCard: (id: string) => Promise<void>;
  updateScratchpadNotes: (text: string) => Promise<void>;
  synthesizeScratchpad: (providerId: string, cardIds?: string[]) => Promise<void>;
  exportScratchpadMarkdown: () => Promise<{ ok: boolean; path?: string }>;
  toggleSyncScroll: (active?: boolean) => Promise<void>;
  toggleMiniMode: (enabled?: boolean) => Promise<void>;
  toggleDarkCss: (instanceId: string) => Promise<void>;
  runLocalBackupNow: () => Promise<{ ok: boolean; path?: string }>;
  openBackupsFolder: () => Promise<void>;
  checkForUpdates: (repoOverride?: string) => Promise<UpdateState>;
  downloadUpdate: () => Promise<UpdateState>;
  installUpdate: () => Promise<{ ok: boolean; message: string }>;
  openReleasePage: () => Promise<void>;
  onUpdateChanged: (cb: (update: UpdateState) => void) => () => void;
  // Real Low-End RAM Optimization
  optimizeMemoryNow: () => Promise<{ freedMb: number; hibernatedCount: number; afterMb: number }>;
  // Custom Sites & Settings
  saveCustomSite: (site: Omit<CustomSite, 'id' | 'category'> & { id?: string }) => Promise<void>;
  deleteCustomSite: (siteId: string) => Promise<void>;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  clearPartitionData: (instanceId: string) => Promise<void>;
  relaunchApp: () => Promise<void>;
  // Local coding agents (Antigravity IDE / agy --hub / Codex CLI)
  getLocalToolsStatus: () => Promise<LocalToolsStatus>;
  launchAntigravityIde: (chooseFolder?: boolean) => Promise<{ ok: boolean; error?: string }>;
  startAntigravityHub: (opts?: { chooseFolder?: boolean; openTab?: boolean }) => Promise<{ ok: boolean; url?: string; error?: string }>;
  stopAntigravityHub: () => Promise<void>;
  launchCodexCli: (chooseFolder?: boolean) => Promise<{ ok: boolean; error?: string }>;
  // Content size sync (for accurate shell layout)
  getContentSize: () => Promise<{ width: number; height: number }>;
  onContentResized: (cb: (size: { width: number; height: number }) => void) => () => void;
  onLiveRatios: (cb: (payload: { workspaceId: string; ratios: SplitRatios }) => void) => () => void;
  onMemoryUpdated: (cb: (snapshot: MemorySnapshot) => void) => () => void;
}

declare global {
  interface Window {
    forAll: ForAllBridge;
  }
}
