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
