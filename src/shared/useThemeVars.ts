import { useEffect } from 'react';
import { paletteToCssVars, resolvePalette, ThemeAppearance, ThemeVariant } from '../../shared/themes';

export function useThemeVars(
  themeId: ThemeVariant | undefined,
  appearance: ThemeAppearance | undefined,
  systemPrefersDark: boolean,
  animations: boolean,
  lowEndMode: boolean
): void {
  useEffect(() => {
    const { palette, mode } = resolvePalette(themeId, appearance, systemPrefersDark);
    const root = document.documentElement;
    const vars = paletteToCssVars(palette);
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
    root.style.colorScheme = mode;
    root.setAttribute('data-theme', themeId || 'yotsuba');
    root.setAttribute('data-appearance', mode);
    root.setAttribute('data-anim', animations && !lowEndMode ? 'on' : 'off');
    root.setAttribute('data-low-end', lowEndMode ? 'on' : 'off');
  }, [themeId, appearance, systemPrefersDark, animations, lowEndMode]);
}
