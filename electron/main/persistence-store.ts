import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { DEFAULT_HOTKEYS } from '../../shared/hotkeys';
import { cloneDefaultRatios } from '../../shared/layout';
import { DEFAULT_PRESETS } from '../../shared/providers';
import { THEMES } from '../../shared/themes';
import {
  AiInstance,
  AppSettings,
  CustomSite,
  PromptItem,
  SavedWorkspacePreset,
  ScratchpadCard,
  SnipHistoryItem,
  TopTab,
} from '../../shared/types';

export interface PersistedData {
  version: number;
  instances: AiInstance[];
  topTabs: TopTab[];
  activeTopTabId: string | null;
  presets: SavedWorkspacePreset[];
  customSites: CustomSite[];
  customPrompts: PromptItem[];
  recentPrompts: string[];
  snipHistory: SnipHistoryItem[];
  scratchpadCards: ScratchpadCard[];
  scratchpadNotes: string;
  settings: AppSettings;
  windowBounds?: { x?: number; y?: number; width: number; height: number; maximized: boolean };
}

export const DEFAULT_SETTINGS: AppSettings = {
  theme: 'yotsuba',
  themeAppearance: 'dark',
  defaultTripleLayout: 'triple-cols',
  hibernateAfterMinutes: 30,
  softwareRendering: false,
  showMemoryPill: true,
  openExternalLinksInTab: true,
  confirmCloseWorkspace: false,
  animations: true,
  lowEndMode: false,
  globalSnipHotkey: true,
  minimizeToTray: false,
  hotkeys: { ...DEFAULT_HOTKEYS },
  optimizerProviderId: 'claude',
  optimizerMode: 'quality',
  optimizerCustomRule: '',
};

export function createSeedData(): PersistedData {
  const now = Date.now();
  const chatgpt: AiInstance = {
    id: 'inst-chatgpt-1',
    providerId: 'chatgpt',
    name: 'ChatGPT',
    partition: 'persist:provider-chatgpt',
    url: 'https://chatgpt.com/',
    lastTitle: 'ChatGPT',
    accent: '#10A37F',
    zoomFactor: 1,
    hibernated: false,
    isLoading: false,
    audioPlaying: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    lastActiveAt: now,
  };
  const claude: AiInstance = {
    id: 'inst-claude-1',
    providerId: 'claude',
    name: 'Claude',
    partition: 'persist:provider-claude',
    url: 'https://claude.ai/new',
    lastTitle: 'Claude',
    accent: '#D97757',
    zoomFactor: 1,
    hibernated: false,
    isLoading: false,
    audioPlaying: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    lastActiveAt: now - 1000,
  };
  const perplexity: AiInstance = {
    id: 'inst-perplexity-1',
    providerId: 'perplexity',
    name: 'Perplexity',
    partition: 'persist:provider-perplexity',
    url: 'https://www.perplexity.ai/',
    lastTitle: 'Perplexity',
    accent: '#20B8CD',
    zoomFactor: 1,
    hibernated: true, // lazy until clicked to keep startup RAM low on 8GB PC
    isLoading: false,
    audioPlaying: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    lastActiveAt: now - 2000,
  };

  return {
    version: 1,
    instances: [chatgpt, claude, perplexity],
    topTabs: [
      { id: 'tab-chatgpt-1', kind: 'single', instanceId: chatgpt.id },
      { id: 'tab-claude-1', kind: 'single', instanceId: claude.id },
      { id: 'tab-perplexity-1', kind: 'single', instanceId: perplexity.id },
      {
        id: 'ws-starter',
        kind: 'workspace',
        name: 'Dual Split',
        layout: 'dual',
        slotInstanceIds: [chatgpt.id, claude.id],
        ratios: cloneDefaultRatios(),
      },
    ],
    activeTopTabId: 'tab-chatgpt-1',
    presets: structuredClone(DEFAULT_PRESETS),
    customSites: [],
    customPrompts: [],
    recentPrompts: [],
    snipHistory: [],
    scratchpadCards: [],
    scratchpadNotes: '',
    settings: { ...DEFAULT_SETTINGS },
  };
}

export class PersistenceStore {
  private filePath: string;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.filePath = path.join(app.getPath('userData'), 'for-all-state.json');
  }

  getFilePath(): string {
    return this.filePath;
  }

  readBootFlagsSync(): { softwareRendering: boolean; lowEndMode: boolean } {
    try {
      if (!fs.existsSync(this.filePath)) return { softwareRendering: false, lowEndMode: false };
      const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf-8'));
      return {
        softwareRendering: Boolean(raw?.settings?.softwareRendering),
        lowEndMode: Boolean(raw?.settings?.lowEndMode),
      };
    } catch {
      return { softwareRendering: false, lowEndMode: false };
    }
  }

  load(): PersistedData {
    try {
      if (!fs.existsSync(this.filePath)) return createSeedData();
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf-8')) as Partial<PersistedData>;
      if (!parsed || !Array.isArray(parsed.instances) || !Array.isArray(parsed.topTabs)) {
        return createSeedData();
      }
      const cleanInstances: AiInstance[] = parsed.instances.map((i) => ({
        ...i,
        isLoading: false,
        audioPlaying: false,
        canGoBack: false,
        canGoForward: false,
        memoryMb: undefined,
      }));
      const rawSettings = (parsed.settings || {}) as Partial<AppSettings> & { theme?: string };
      let migratedTheme: string | undefined = rawSettings.theme;
      let migratedAppearance = rawSettings.themeAppearance;
      if (migratedTheme === 'espresso') {
        migratedTheme = 'yotsuba';
        migratedAppearance = migratedAppearance || 'dark';
      } else if (migratedTheme === 'dark') {
        migratedTheme = 'monochrome';
        migratedAppearance = 'dark';
      } else if (migratedTheme === 'light') {
        migratedTheme = 'monochrome';
        migratedAppearance = 'light';
      } else if (!THEMES.some((t) => t.id === migratedTheme)) {
        migratedTheme = 'yotsuba';
      }
      return {
        version: 3,
        instances: cleanInstances,
        topTabs: parsed.topTabs,
        activeTopTabId: parsed.activeTopTabId ?? parsed.topTabs[0]?.id ?? null,
        presets: Array.isArray(parsed.presets) ? parsed.presets : structuredClone(DEFAULT_PRESETS),
        customSites: Array.isArray(parsed.customSites) ? parsed.customSites : [],
        customPrompts: Array.isArray(parsed.customPrompts) ? parsed.customPrompts : [],
        recentPrompts: Array.isArray(parsed.recentPrompts) ? parsed.recentPrompts.slice(0, 15) : [],
        snipHistory: Array.isArray(parsed.snipHistory) ? parsed.snipHistory.slice(0, 10) : [],
        scratchpadCards: Array.isArray(parsed.scratchpadCards) ? parsed.scratchpadCards.slice(0, 40) : [],
        scratchpadNotes: typeof parsed.scratchpadNotes === 'string' ? parsed.scratchpadNotes : '',
        settings: {
          ...DEFAULT_SETTINGS,
          ...rawSettings,
          theme: migratedTheme as AppSettings['theme'],
          themeAppearance: migratedAppearance || DEFAULT_SETTINGS.themeAppearance,
          // Upgrade existing v2 installs so global background snip works out of the box
          globalSnipHotkey:
            (parsed.version ?? 1) < 3 ? true : rawSettings.globalSnipHotkey ?? true,
          minimizeToTray: rawSettings.minimizeToTray ?? false,
          hotkeys: { ...DEFAULT_HOTKEYS, ...(rawSettings.hotkeys || {}) },
        },
        windowBounds: parsed.windowBounds,
      };
    } catch {
      return createSeedData();
    }
  }

  scheduleSave(data: PersistedData, delayMs = 250): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow(data);
    }, delayMs);
  }

  saveNow(data: PersistedData): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmpPath = `${this.filePath}.tmp`;
      fs.writeFileSync(tmpPath, JSON.stringify(data, null, 2), 'utf-8');
      fs.renameSync(tmpPath, this.filePath);
    } catch {
      // ignore non-fatal disk write error
    }
  }
}
