import { useEffect, useState } from 'react';
import { paletteToCssVars, resolvePalette, ThemeAppearance, ThemeVariant } from '../../shared/themes';

export type AnimationsMode = 'on' | 'system' | 'off';

export function resolveAnimationsMode(
  animations: boolean | undefined,
  animationsMode?: AnimationsMode
): AnimationsMode {
  if (animationsMode === 'on' || animationsMode === 'system' || animationsMode === 'off') {
    return animationsMode;
  }
  return animations === false ? 'off' : 'on';
}

export function useSystemReducedMotion(): boolean {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReduced(e.matches);
    setReduced(mq.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export function useThemeVars(
  themeId: ThemeVariant | undefined,
  appearance: ThemeAppearance | undefined,
  systemPrefersDark: boolean,
  animations: boolean,
  lowEndMode: boolean,
  animationsMode?: AnimationsMode
): void {
  const osReduced = useSystemReducedMotion();
  useEffect(() => {
    const { palette, mode } = resolvePalette(themeId, appearance, systemPrefersDark);
    const root = document.documentElement;
    const vars = paletteToCssVars(palette);
    for (const [key, value] of Object.entries(vars)) {
      root.style.setProperty(key, value);
    }
    const animMode = resolveAnimationsMode(animations, animationsMode);
    const effectiveOn =
      !lowEndMode && (animMode === 'on' || (animMode === 'system' && !osReduced));
    root.style.colorScheme = mode;
    root.setAttribute('data-theme', themeId || 'yotsuba');
    root.setAttribute('data-appearance', mode);
    root.setAttribute('data-anim-mode', animMode);
    root.setAttribute('data-anim', effectiveOn ? 'on' : 'off');
    root.setAttribute('data-low-end', lowEndMode ? 'on' : 'off');
  }, [themeId, appearance, systemPrefersDark, animations, lowEndMode, animationsMode, osReduced]);
}
