import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import { DEFAULT_TOOLBAR_PINNED_IDS } from '../../shared/constants';
import { DEFAULT_HOTKEYS } from '../../shared/hotkeys';
import { cloneDefaultRatios } from '../../shared/layout';
import { DEFAULT_PRESETS } from '../../shared/providers';
import { THEMES } from '../../shared/themes';
import { isCrostiniLinux } from './linux-env';
import {
  AiInstance,
  AppSettings,
  CustomSite,
  PromptItem,
  SavedWorkspacePreset,
  ScratchpadCard,
  SnipHistoryItem,
  TopTab,
  VaultFileItem,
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
  vaultFiles: VaultFileItem[];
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
  animationsMode: 'on',
  lowEndMode: false,
  globalSnipHotkey: true,
  minimizeToTray: false,
  hotkeys: { ...DEFAULT_HOTKEYS },
  optimizerProviderId: 'claude',
  optimizerMode: 'quality',
  optimizerCustomRule: '',
  toolbarPinnedIds: [...DEFAULT_TOOLBAR_PINNED_IDS],
  neverHibernateProviderIds: [],
  broadcastAutoSend: false,
  promptVars: { lang: 'TypeScript', tone: 'concise' },
  autoBackupEnabled: true,
  autoCheckUpdates: true,
  updateRepo: 'Piedusty/For-All',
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
  const crostini = isCrostiniLinux();
  const claude: AiInstance = {
    id: 'inst-claude-1',
    providerId: 'claude',
    name: 'Claude',
    partition: 'persist:provider-claude',
    url: 'https://claude.ai/new',
    lastTitle: 'Claude',
    accent: '#D97757',
    zoomFactor: 1,
    hibernated: crostini, // On low-RAM Crostini containers, start with 1 active AI view to avoid boot lag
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
  const duckai: AiInstance = {
    id: 'inst-duckai-1',
    providerId: 'duckai',
    name: 'Duck.ai',
    partition: 'persist:provider-duckai',
    url: 'https://duck.ai/',
    lastTitle: 'Duck.ai',
    accent: '#DE5833',
    zoomFactor: 1,
    hibernated: true, // lazy until clicked to keep startup RAM low
    isLoading: false,
    audioPlaying: false,
    muted: false,
    canGoBack: false,
    canGoForward: false,
    lastActiveAt: now - 3000,
  };

  return {
    version: 4,
    instances: [chatgpt, claude, perplexity, duckai],
    topTabs: [
      { id: 'tab-chatgpt-1', kind: 'single', instanceId: chatgpt.id },
      { id: 'tab-claude-1', kind: 'single', instanceId: claude.id },
      { id: 'tab-perplexity-1', kind: 'single', instanceId: perplexity.id },
      { id: 'tab-duckai-1', kind: 'single', instanceId: duckai.id },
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
    vaultFiles: [],
    scratchpadCards: [],
    scratchpadNotes: '',
    settings: {
      ...DEFAULT_SETTINGS,
      ...(crostini ? { hibernateAfterMinutes: 10 } : {}),
    },
  };
}

export class PersistenceStore {
  private filePath: string;
  private backupDir: string;
  private saveTimer: NodeJS.Timeout | null = null;
  private cachedBackupInfo: { lastBackupAt?: number; backupCount: number } = { backupCount: 0 };

  constructor() {
    this.filePath = path.join(app.getPath('userData'), 'for-all-state.json');
    this.backupDir = path.join(app.getPath('userData'), 'backups');
    this.refreshBackupInfo();
  }

  getFilePath(): string {
    return this.filePath;
  }

  getBackupDir(): string {
    return this.backupDir;
  }

  private refreshBackupInfo(): void {
    try {
      if (!fs.existsSync(this.backupDir)) {
        this.cachedBackupInfo = { backupCount: 0 };
        return;
      }
      const files = fs
        .readdirSync(this.backupDir)
        .filter((f) => f.endsWith('.json'))
        .sort();
      if (!files.length) {
        this.cachedBackupInfo = { backupCount: 0 };
        return;
      }
      const newest = path.join(this.backupDir, files[files.length - 1]);
      this.cachedBackupInfo = {
        lastBackupAt: fs.statSync(newest).mtimeMs,
        backupCount: files.length,
      };
    } catch {
      this.cachedBackupInfo = { backupCount: 0 };
    }
  }

  getBackupInfo(): { lastBackupAt?: number; backupCount: number } {
    return this.cachedBackupInfo;
  }

  runBackup(data: PersistedData, force = false): { ok: boolean; path?: string } {
    try {
      fs.mkdirSync(this.backupDir, { recursive: true });
      const day = new Date().toISOString().slice(0, 10);
      const outPath = path.join(this.backupDir, `for-all-backup-${day}.json`);
      if (!force && fs.existsSync(outPath)) {
        return { ok: true, path: outPath };
      }
      const payload = {
        version: 1,
        backedUpAt: new Date().toISOString(),
        presets: data.presets,
        customSites: data.customSites,
        customPrompts: data.customPrompts,
        scratchpadCards: data.scratchpadCards,
        scratchpadNotes: data.scratchpadNotes,
        settings: data.settings,
      };
      const tmp = `${outPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload, null, 2), 'utf-8');
      fs.renameSync(tmp, outPath);

      // Keep the latest 7 daily backups
      const all = fs
        .readdirSync(this.backupDir)
        .filter((f) => f.startsWith('for-all-backup-') && f.endsWith('.json'))
        .sort();
      while (all.length > 7) {
        const old = all.shift();
        if (old) {
          try {
            fs.unlinkSync(path.join(this.backupDir, old));
          } catch {
            // ignore
          }
        }
      }
      this.refreshBackupInfo();
      return { ok: true, path: outPath };
    } catch {
      return { ok: false };
    }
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
      const instanceIds = new Set(cleanInstances.map((i) => i.id));
      const cleanTopTabs: TopTab[] = parsed.topTabs.filter((t) =>
        t && t.kind === 'single'
          ? instanceIds.has(t.instanceId)
          : t && t.kind === 'workspace' && Array.isArray(t.slotInstanceIds)
      );
      const cleanCustomSites: CustomSite[] = Array.isArray(parsed.customSites)
        ? parsed.customSites.filter((s) => {
            try {
              const p = new URL(String(s?.url || ''));
              return p.protocol === 'https:' || p.protocol === 'http:';
            } catch {
              return false;
            }
          })
        : [];
      const cleanSnips: SnipHistoryItem[] = Array.isArray(parsed.snipHistory)
        ? parsed.snipHistory
            .filter((s) => Boolean(s?.filePath && fs.existsSync(s.filePath)))
            .slice(0, 10)
        : [];
      const cleanVault: VaultFileItem[] = Array.isArray(parsed.vaultFiles)
        ? parsed.vaultFiles.filter((f) => Boolean(f?.filePath && fs.existsSync(f.filePath)))
        : [];
      const migratedPinned = Array.isArray(rawSettings.toolbarPinnedIds)
        ? [...rawSettings.toolbarPinnedIds]
        : [...DEFAULT_TOOLBAR_PINNED_IDS];
      // Ensure v4 upgrade puts the new File Container icon right beside Snip once
      if ((parsed.version ?? 1) < 4 && !migratedPinned.includes('vault')) {
        const snipIdx = migratedPinned.indexOf('snip');
        if (snipIdx >= 0) migratedPinned.splice(snipIdx + 1, 0, 'vault');
        else migratedPinned.push('vault');
      }
      const activeId =
        parsed.activeTopTabId && cleanTopTabs.some((t) => t.id === parsed.activeTopTabId)
          ? parsed.activeTopTabId
          : cleanTopTabs[0]?.id ?? null;

      return {
        version: 4,
        instances: cleanInstances,
        topTabs: cleanTopTabs,
        activeTopTabId: activeId,
        presets: Array.isArray(parsed.presets) ? parsed.presets : structuredClone(DEFAULT_PRESETS),
        customSites: cleanCustomSites,
        customPrompts: Array.isArray(parsed.customPrompts) ? parsed.customPrompts : [],
        recentPrompts: Array.isArray(parsed.recentPrompts)
          ? parsed.recentPrompts.slice(0, 15).map((p) => String(p).slice(0, 2000))
          : [],
        snipHistory: cleanSnips,
        vaultFiles: cleanVault,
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
          animationsMode:
            rawSettings.animationsMode === 'on' ||
            rawSettings.animationsMode === 'system' ||
            rawSettings.animationsMode === 'off'
              ? rawSettings.animationsMode
              : rawSettings.animations === false
                ? 'off'
                : 'on',
          hotkeys: { ...DEFAULT_HOTKEYS, ...(rawSettings.hotkeys || {}) },
          toolbarPinnedIds: migratedPinned,
          neverHibernateProviderIds: Array.isArray(rawSettings.neverHibernateProviderIds)
            ? rawSettings.neverHibernateProviderIds
            : [],
          broadcastAutoSend: rawSettings.broadcastAutoSend ?? false,
          promptVars:
            rawSettings.promptVars && typeof rawSettings.promptVars === 'object'
              ? rawSettings.promptVars
              : { lang: 'TypeScript', tone: 'concise' },
          autoBackupEnabled: rawSettings.autoBackupEnabled ?? true,
          autoCheckUpdates: rawSettings.autoCheckUpdates ?? true,
          updateRepo:
            typeof rawSettings.updateRepo === 'string' && rawSettings.updateRepo.trim()
              ? rawSettings.updateRepo.trim()
              : 'Piedusty/For-All',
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
