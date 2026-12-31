export const CHROME = {
  TAB_BAR_HEIGHT: 40,
  TOOLBAR_HEIGHT: 38,
  BROADCAST_BAR_HEIGHT: 44,
  TILE_HEADER_HEIGHT: 28,
  GUTTER_PX: 6,
  CROSSHAIR_SIZE: 14,
  MIN_PANE_W: 280,
  MIN_TRIPLE_COL_W: 240,
  MIN_PANE_H: 180,
  DEFAULT_WINDOW_W: 1300,
  DEFAULT_WINDOW_H: 700,
  MIN_WINDOW_W: 860,
  MIN_WINDOW_H: 520,
} as const;

export const DEFAULT_RATIOS = {
  dual: { x: 0.5 },
  'triple-cols': { x1: 1 / 3, x2: 2 / 3 },
  'triple-main-right': { x: 0.55, yRight: 0.5 },
  quad: { x: 0.5, y: 0.5 },
};

export const LAYOUT_SLOT_COUNT = {
  dual: 2,
  'triple-cols': 3,
  'triple-main-right': 3,
  quad: 4,
} as const;

export const LAYOUT_LABELS = {
  dual: 'Dual (2)',
  'triple-cols': 'Triple (3 Columns)',
  'triple-main-right': 'Triple (Main + 2)',
  quad: 'Quad (2×2)',
} as const;

export const DEFAULT_TOOLBAR_PINNED_IDS = ['optimizer', 'snip', 'vault'] as const;

export const ALL_TOOLBAR_TOOL_IDS = [
  'optimizer',
  'snip',
  'vault',
  'scratchpad',
  'prompts',
  'history',
  'commandPalette',
  'quickTheme',
  'miniCompanion',
] as const;

export const TOOLBAR_TOOL_META = {
  optimizer: { label: 'Prompt Optimizer', short: 'Optimize', hotkeyKey: 'promptOptimizer' },
  snip: { label: 'Snip Screen', short: 'Snip', hotkeyKey: 'snip' },
  vault: { label: 'File Container', short: 'Files', hotkeyKey: null },
  scratchpad: { label: 'Cross-AI Scratchpad', short: 'Notes', hotkeyKey: 'scratchpad' },
  prompts: { label: 'Prompt Library', short: 'Library', hotkeyKey: 'prompts' },
  history: { label: 'Clip & Snip History', short: 'History', hotkeyKey: 'history' },
  commandPalette: { label: 'Command Palette', short: 'Commands', hotkeyKey: 'commandPalette' },
  quickTheme: { label: 'Quick Theme Switcher', short: 'Themes', hotkeyKey: null },
  miniCompanion: { label: 'Mini Companion Mode', short: 'Mini', hotkeyKey: null },
} as const;
