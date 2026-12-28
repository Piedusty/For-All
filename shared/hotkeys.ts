export type HotkeyActionId =
  | 'snip'
  | 'commandPalette'
  | 'newTab'
  | 'closeTab'
  | 'prompts'
  | 'promptOptimizer'
  | 'history'
  | 'scratchpad'
  | 'broadcast'
  | 'find'
  | 'reload'
  | 'modeSingle'
  | 'modeDual'
  | 'modeTriple'
  | 'modeQuad';

export type HotkeyMap = Record<HotkeyActionId, string>;

export interface HotkeyActionMeta {
  id: HotkeyActionId;
  label: string;
  description: string;
  defaultCombo: string;
}

export const HOTKEY_ACTIONS: HotkeyActionMeta[] = [
  { id: 'snip', label: 'Snip Screenshot', description: 'Capture region to clipboard / active pane', defaultCombo: 'Ctrl+Shift+S' },
  { id: 'promptOptimizer', label: 'Prompt Optimizer', description: 'Optimize wording for fewer tokens & higher quality', defaultCombo: 'Ctrl+Shift+O' },
  { id: 'commandPalette', label: 'Command Palette', description: 'Jump to tabs, workspaces, layouts, or actions', defaultCombo: 'Ctrl+K' },
  { id: 'prompts', label: 'Prompt Library', description: 'Browse, save, and paste reusable templates', defaultCombo: 'Ctrl+Shift+P' },
  { id: 'history', label: 'Clip & Snip History', description: 'Reuse your last 10 screenshots and prompts', defaultCombo: 'Ctrl+Shift+H' },
  { id: 'scratchpad', label: 'Cross-AI Scratchpad', description: 'Pin answers from multiple AIs & synthesize', defaultCombo: 'Ctrl+Shift+N' },
  { id: 'newTab', label: 'New AI Tab / Launcher', description: 'Open a new AI tab or Split Workspace', defaultCombo: 'Ctrl+T' },
  { id: 'closeTab', label: 'Close Active Tab', description: 'Close the current top-level tab', defaultCombo: 'Ctrl+W' },
  { id: 'broadcast', label: 'Broadcast Prompt Bar', description: 'Toggle multi-pane paste bar in Split Workspace', defaultCombo: 'Ctrl+B' },
  { id: 'find', label: 'Find in Page', description: 'Search text inside the focused AI pane', defaultCombo: 'Ctrl+F' },
  { id: 'reload', label: 'Reload Active Pane', description: 'Refresh the currently focused AI page', defaultCombo: 'Ctrl+R' },
  { id: 'modeSingle', label: 'Single Tab Mode', description: 'Switch to Individual Tab view', defaultCombo: 'Ctrl+Shift+1' },
  { id: 'modeDual', label: 'Dual Split (2)', description: 'Arrange 2 AI websites side by side', defaultCombo: 'Ctrl+Shift+2' },
  { id: 'modeTriple', label: 'Triple Split (3)', description: 'Arrange 3 AI websites together', defaultCombo: 'Ctrl+Shift+3' },
  { id: 'modeQuad', label: 'Quad Split (2×2)', description: 'Arrange 4 AI websites in a 2×2 grid', defaultCombo: 'Ctrl+Shift+4' },
];

export const DEFAULT_HOTKEYS: HotkeyMap = {
  snip: 'Ctrl+Shift+S',
  promptOptimizer: 'Ctrl+Shift+O',
  commandPalette: 'Ctrl+K',
  prompts: 'Ctrl+Shift+P',
  history: 'Ctrl+Shift+H',
  scratchpad: 'Ctrl+Shift+N',
  newTab: 'Ctrl+T',
  closeTab: 'Ctrl+W',
  broadcast: 'Ctrl+B',
  find: 'Ctrl+F',
  reload: 'Ctrl+R',
  modeSingle: 'Ctrl+Shift+1',
  modeDual: 'Ctrl+Shift+2',
  modeTriple: 'Ctrl+Shift+3',
  modeQuad: 'Ctrl+Shift+4',
};

function normalizeKeyName(raw: string): string {
  const k = raw.trim();
  if (!k) return '';
  if (k === ' ') return 'Space';
  const lower = k.toLowerCase();
  if (['control', 'ctrl', 'shift', 'alt', 'meta', 'os', 'command'].includes(lower)) return '';
  if (lower.length === 1) return lower.toUpperCase();
  if (lower === 'escape') return 'Esc';
  if (lower === 'arrowup') return 'Up';
  if (lower === 'arrowdown') return 'Down';
  if (lower === 'arrowleft') return 'Left';
  if (lower === 'arrowright') return 'Right';
  return k.charAt(0).toUpperCase() + k.slice(1).toLowerCase();
}

export function comboFromParts(parts: {
  ctrl: boolean;
  shift: boolean;
  alt: boolean;
  key: string;
}): string {
  const main = normalizeKeyName(parts.key);
  if (!main) return '';
  const tokens: string[] = [];
  if (parts.ctrl) tokens.push('Ctrl');
  if (parts.alt) tokens.push('Alt');
  if (parts.shift) tokens.push('Shift');
  tokens.push(main);
  return tokens.join('+');
}

export function electronInputToCombo(input: {
  control: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  key: string;
}): string {
  return comboFromParts({
    ctrl: Boolean(input.control || input.meta),
    alt: Boolean(input.alt),
    shift: Boolean(input.shift),
    key: input.key,
  });
}

export function comboToElectronAccelerator(combo: string): string {
  return combo
    .replace(/\bCtrl\b/gi, 'CommandOrControl')
    .replace(/\bEsc\b/gi, 'Escape')
    .replace(/\+\+$/, '+Plus');
}

export function matchHotkey(combo: string, hotkeys: HotkeyMap): HotkeyActionId | null {
  if (!combo) return null;
  const target = combo.toLowerCase();
  for (const [id, bound] of Object.entries(hotkeys) as Array<[HotkeyActionId, string]>) {
    if (bound && bound.toLowerCase() === target) {
      return id;
    }
  }
  return null;
}
