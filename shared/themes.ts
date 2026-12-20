export type ThemeVariant =
  | 'yotsuba'
  | 'tokyo-night'
  | 'monochrome'
  | 'lavender'
  | 'midnight-dusk'
  | 'nord'
  | 'strawberry-daiquiri'
  | 'tako'
  | 'teal-turquoise'
  | 'tidal-wave'
  | 'yin-yang';

export type ThemeAppearance = 'system' | 'light' | 'dark';

export interface ThemePalette {
  stripBg: string;
  tabHover: string;
  tabActive: string;
  tabActiveEdge: string;
  tabSep: string;
  toolbarBg: string;
  toolbarBorder: string;
  surface: string;
  surfaceElevated: string;
  surfaceHover: string;
  surfaceActive: string;
  gutterBg: string;
  gutterHandle: string;
  gutterHover: string;
  tileHeaderBg: string;
  tileHeaderFocused: string;
  canvasBg: string;
  text: string;
  textTabInactive: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentInk: string;
  accentSoft: string;
  border: string;
  borderStrong: string;
  inputBg: string;
}

export interface ThemeDef {
  id: ThemeVariant;
  name: string;
  /** Preview swatch pair shown inside the theme card (matches Tachiyomi/Mihon style) */
  swatchA: string;
  swatchB: string;
  dark: ThemePalette;
  light: ThemePalette;
}

function makePalette(p: {
  stripBg: string;
  surface: string;
  surfaceElevated: string;
  surfaceHover: string;
  surfaceActive: string;
  canvasBg: string;
  text: string;
  textSecondary: string;
  textMuted: string;
  accent: string;
  accentInk: string;
  isDark: boolean;
}): ThemePalette {
  const alphaBorder = p.isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,17,21,0.1)';
  const alphaBorderStrong = p.isDark ? 'rgba(255,255,255,0.2)' : 'rgba(15,17,21,0.2)';
  const alphaSep = p.isDark ? 'rgba(255,255,255,0.15)' : 'rgba(15,17,21,0.14)';
  return {
    stripBg: p.stripBg,
    tabHover: p.isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.55)',
    tabActive: p.surfaceElevated,
    tabActiveEdge: p.surfaceHover,
    tabSep: alphaSep,
    toolbarBg: p.surfaceElevated,
    toolbarBorder: alphaBorder,
    surface: p.surface,
    surfaceElevated: p.surfaceElevated,
    surfaceHover: p.surfaceHover,
    surfaceActive: p.surfaceActive,
    gutterBg: p.stripBg,
    gutterHandle: p.isDark ? 'rgba(255,255,255,0.18)' : 'rgba(15,17,21,0.2)',
    gutterHover: p.accent,
    tileHeaderBg: p.surface,
    tileHeaderFocused: p.surfaceHover,
    canvasBg: p.canvasBg,
    text: p.text,
    textTabInactive: p.textSecondary,
    textSecondary: p.textSecondary,
    textMuted: p.textMuted,
    accent: p.accent,
    accentInk: p.accentInk,
    accentSoft: p.isDark ? 'color-mix(in srgb, ' + p.accent + ' 20%, transparent)' : 'color-mix(in srgb, ' + p.accent + ' 14%, transparent)',
    border: alphaBorder,
    borderStrong: alphaBorderStrong,
    inputBg: p.isDark ? 'rgba(0,0,0,0.35)' : 'rgba(15,17,21,0.055)',
  };
}

export const THEMES: ThemeDef[] = [
  {
    id: 'yotsuba',
    name: 'Yotsuba',
    swatchA: '#e4c269',
    swatchB: '#f3ad90',
    dark: makePalette({
      isDark: true,
      stripBg: '#1e140e',
      surface: '#281b14',
      surfaceElevated: '#36241b',
      surfaceHover: '#483024',
      surfaceActive: '#573b2c',
      canvasBg: '#150d09',
      text: '#f7eee7',
      textSecondary: '#cfb6a3',
      textMuted: '#997f6c',
      accent: '#f3ad90',
      accentInk: '#25150e',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#f0dfd2',
      surface: '#fff8f3',
      surfaceElevated: '#fcf1e8',
      surfaceHover: '#f3e2d4',
      surfaceActive: '#e9d2bf',
      canvasBg: '#faf3ed',
      text: '#2c1c13',
      textSecondary: '#65493a',
      textMuted: '#8a6c5b',
      accent: '#c76138',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'tokyo-night',
    name: 'Tokyo Night',
    swatchA: '#a78bfa',
    swatchB: '#67e8f9',
    dark: makePalette({
      isDark: true,
      stripBg: '#13141f',
      surface: '#1a1b2a',
      surfaceElevated: '#23253a',
      surfaceHover: '#2c304a',
      surfaceActive: '#363b5a',
      canvasBg: '#0f1018',
      text: '#e4e8ff',
      textSecondary: '#a9b1d6',
      textMuted: '#6f779c',
      accent: '#7aa2f7',
      accentInk: '#0f111a',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#d8ddec',
      surface: '#f5f6fb',
      surfaceElevated: '#eceff8',
      surfaceHover: '#e1e5f2',
      surfaceActive: '#d3d9ec',
      canvasBg: '#f0f2f9',
      text: '#1f2335',
      textSecondary: '#4c5475',
      textMuted: '#727b9c',
      accent: '#3d59a1',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'monochrome',
    name: 'Monochrome',
    swatchA: '#7a7a7a',
    swatchB: '#ffffff',
    dark: makePalette({
      isDark: true,
      stripBg: '#000000',
      surface: '#0d0d0d',
      surfaceElevated: '#1a1a1a',
      surfaceHover: '#262626',
      surfaceActive: '#333333',
      canvasBg: '#000000',
      text: '#ffffff',
      textSecondary: '#bcbcbc',
      textMuted: '#7a7a7a',
      accent: '#ffffff',
      accentInk: '#000000',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#e2e2e2',
      surface: '#ffffff',
      surfaceElevated: '#f5f5f5',
      surfaceHover: '#ebebeb',
      surfaceActive: '#dedede',
      canvasBg: '#f9f9f9',
      text: '#000000',
      textSecondary: '#424242',
      textMuted: '#737373',
      accent: '#111111',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'lavender',
    name: 'Lavender',
    swatchA: '#7c3aed',
    swatchB: '#c4b5fd',
    dark: makePalette({
      isDark: true,
      stripBg: '#161124',
      surface: '#1f1833',
      surfaceElevated: '#2a2145',
      surfaceHover: '#362a57',
      surfaceActive: '#423469',
      canvasBg: '#120d1d',
      text: '#f1ecff',
      textSecondary: '#c1b4e6',
      textMuted: '#8879b3',
      accent: '#b494ff',
      accentInk: '#1c1233',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#e5dcf5',
      surface: '#faf7ff',
      surfaceElevated: '#f2ecfd',
      surfaceHover: '#e8dff9',
      surfaceActive: '#dbd0f5',
      canvasBg: '#f6f2fd',
      text: '#23163b',
      textSecondary: '#58447a',
      textMuted: '#7f6ca1',
      accent: '#6d28d9',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'midnight-dusk',
    name: 'Midnight Dusk',
    swatchA: '#43d14a',
    swatchB: '#f01f68',
    dark: makePalette({
      isDark: true,
      stripBg: '#121218',
      surface: '#191922',
      surfaceElevated: '#232330',
      surfaceHover: '#2e2e3e',
      surfaceActive: '#3a3a4d',
      canvasBg: '#0c0c11',
      text: '#f5eff2',
      textSecondary: '#b9adb5',
      textMuted: '#81747d',
      accent: '#f02b70',
      accentInk: '#ffffff',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#eddce3',
      surface: '#fff7fa',
      surfaceElevated: '#f8ebf0',
      surfaceHover: '#f1dfe6',
      surfaceActive: '#e8cfd9',
      canvasBg: '#fcf2f6',
      text: '#2b131d',
      textSecondary: '#66404f',
      textMuted: '#8f6978',
      accent: '#d61e5c',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'nord',
    name: 'Nord',
    swatchA: '#5e81ac',
    swatchB: '#88c0d0',
    dark: makePalette({
      isDark: true,
      stripBg: '#232831',
      surface: '#2b313d',
      surfaceElevated: '#343b49',
      surfaceHover: '#3e4758',
      surfaceActive: '#485266',
      canvasBg: '#1f232b',
      text: '#eceff4',
      textSecondary: '#b8c4d9',
      textMuted: '#7e8ba3',
      accent: '#88c0d0',
      accentInk: '#1e242e',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#d8dee9',
      surface: '#f5f7fa',
      surfaceElevated: '#eceff4',
      surfaceHover: '#e1e6ef',
      surfaceActive: '#d3dae6',
      canvasBg: '#f0f3f8',
      text: '#2e3440',
      textSecondary: '#4c566a',
      textMuted: '#6d7991',
      accent: '#4f769d',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'strawberry-daiquiri',
    name: 'Strawberry Daiquiri',
    swatchA: '#e5be67',
    swatchB: '#ef5777',
    dark: makePalette({
      isDark: true,
      stripBg: '#1d1417',
      surface: '#271b1f',
      surfaceElevated: '#342429',
      surfaceHover: '#442f36',
      surfaceActive: '#523941',
      canvasBg: '#150e10',
      text: '#fceef1',
      textSecondary: '#d1aeb6',
      textMuted: '#99757e',
      accent: '#f48ea4',
      accentInk: '#2c131a',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#f3d8de',
      surface: '#fff8f9',
      surfaceElevated: '#fcecef',
      surfaceHover: '#f5dfe4',
      surfaceActive: '#ecd0d7',
      canvasBg: '#fcf2f4',
      text: '#33151d',
      textSecondary: '#6d444e',
      textMuted: '#966b76',
      accent: '#d63e61',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'tako',
    name: 'Tako',
    swatchA: '#6c5ce7',
    swatchB: '#f3b37a',
    dark: makePalette({
      isDark: true,
      stripBg: '#171722',
      surface: '#20202f',
      surfaceElevated: '#2a2a3e',
      surfaceHover: '#35354f',
      surfaceActive: '#414161',
      canvasBg: '#12121a',
      text: '#f5f1eb',
      textSecondary: '#bbb5cc',
      textMuted: '#837c99',
      accent: '#f3b37a',
      accentInk: '#221a12',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#e4dff0',
      surface: '#faf8ff',
      surfaceElevated: '#f1eef9',
      surfaceHover: '#e6e1f4',
      surfaceActive: '#d9d2ed',
      canvasBg: '#f5f3fb',
      text: '#222038',
      textSecondary: '#555175',
      textMuted: '#7b779b',
      accent: '#d97a29',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'teal-turquoise',
    name: 'Teal & Turquoise',
    swatchA: '#9e1c20',
    swatchB: '#2ad4bf',
    dark: makePalette({
      isDark: true,
      stripBg: '#0e1719',
      surface: '#142022',
      surfaceElevated: '#1d2d30',
      surfaceHover: '#263b3e',
      surfaceActive: '#30494d',
      canvasBg: '#0a1112',
      text: '#e6fbf8',
      textSecondary: '#9ec4bf',
      textMuted: '#688f8a',
      accent: '#2ad4bf',
      accentInk: '#092420',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#d0e8e5',
      surface: '#f4fcfa',
      surfaceElevated: '#e8f6f4',
      surfaceHover: '#d9eeea',
      surfaceActive: '#c8e4df',
      canvasBg: '#eef8f6',
      text: '#0d2926',
      textSecondary: '#3b615d',
      textMuted: '#608581',
      accent: '#0d9488',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'tidal-wave',
    name: 'Tidal Wave',
    swatchA: '#4ade80',
    swatchB: '#38bdf8',
    dark: makePalette({
      isDark: true,
      stripBg: '#071726',
      surface: '#0c2136',
      surfaceElevated: '#122e4a',
      surfaceHover: '#193b5e',
      surfaceActive: '#214973',
      canvasBg: '#05111d',
      text: '#e8f5ff',
      textSecondary: '#9dc0de',
      textMuted: '#668caf',
      accent: '#38bdf8',
      accentInk: '#062033',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#d0e4f7',
      surface: '#f4f9ff',
      surfaceElevated: '#e8f2fc',
      surfaceHover: '#dae9f9',
      surfaceActive: '#c9dff5',
      canvasBg: '#eef5fc',
      text: '#0b2540',
      textSecondary: '#395d82',
      textMuted: '#6081a3',
      accent: '#0284c7',
      accentInk: '#ffffff',
    }),
  },
  {
    id: 'yin-yang',
    name: 'Yin & Yang',
    swatchA: '#0b0b0c',
    swatchB: '#f5f5f5',
    dark: makePalette({
      isDark: true,
      stripBg: '#0d0d11',
      surface: '#14141a',
      surfaceElevated: '#1f1f27',
      surfaceHover: '#2b2b36',
      surfaceActive: '#383845',
      canvasBg: '#08080b',
      text: '#f5f5f7',
      textSecondary: '#b4b4c0',
      textMuted: '#787886',
      accent: '#f5f5f7',
      accentInk: '#0b0b0f',
    }),
    light: makePalette({
      isDark: false,
      stripBg: '#dfe1e6',
      surface: '#ffffff',
      surfaceElevated: '#f4f5f7',
      surfaceHover: '#e8eaef',
      surfaceActive: '#dcdfe6',
      canvasBg: '#f8f9fb',
      text: '#0f1014',
      textSecondary: '#474a57',
      textMuted: '#6e7282',
      accent: '#0f1014',
      accentInk: '#ffffff',
    }),
  },
];

export function resolveThemeDef(id: string | undefined): ThemeDef {
  return THEMES.find((t) => t.id === id) || THEMES[0];
}

export function resolvePalette(
  id: string | undefined,
  appearance: ThemeAppearance | undefined,
  systemPrefersDark: boolean
): { palette: ThemePalette; mode: 'light' | 'dark'; theme: ThemeDef } {
  const theme = resolveThemeDef(id);
  const mode: 'light' | 'dark' =
    appearance === 'light'
      ? 'light'
      : appearance === 'dark'
        ? 'dark'
        : systemPrefersDark
          ? 'dark'
          : 'light';
  return { palette: mode === 'dark' ? theme.dark : theme.light, mode, theme };
}

export function paletteToCssVars(p: ThemePalette): Record<string, string> {
  return {
    '--strip-bg': p.stripBg,
    '--tab-hover': p.tabHover,
    '--tab-active': p.tabActive,
    '--tab-active-edge': p.tabActiveEdge,
    '--tab-sep': p.tabSep,
    '--toolbar-bg': p.toolbarBg,
    '--toolbar-border': p.toolbarBorder,
    '--surface': p.surface,
    '--surface-elevated': p.surfaceElevated,
    '--surface-hover': p.surfaceHover,
    '--surface-active': p.surfaceActive,
    '--gutter-bg': p.gutterBg,
    '--gutter-handle': p.gutterHandle,
    '--gutter-hover': p.gutterHover,
    '--tile-header-bg': p.tileHeaderBg,
    '--tile-header-focused': p.tileHeaderFocused,
    '--canvas-bg': p.canvasBg,
    '--text': p.text,
    '--text-tab-inactive': p.textTabInactive,
    '--text-secondary': p.textSecondary,
    '--text-muted': p.textMuted,
    '--accent': p.accent,
    '--accent-ink': p.accentInk,
    '--accent-soft': p.accentSoft,
    '--border': p.border,
    '--border-strong': p.borderStrong,
    '--input-bg': p.inputBg,
  };
}
