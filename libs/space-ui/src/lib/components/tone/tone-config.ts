import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';

/**
 * How much of the palette the tone puts on screen.
 *
 *  soft     tinted fill, palette-coloured text — badges, alerts, status chips
 *  solid    filled with the 500, text on top of it — emphasis
 *  outline  no fill, palette-coloured text and border
 *  ghost    no fill, no border, palette-coloured text only
 */
export type ToneVariant = 'soft' | 'solid' | 'outline' | 'ghost';

/**
 * The light/dark pair for every variant, written once.
 *
 * These read `--color-50 … --color-950`, which <sa-tone> scopes onto its own
 * host element from the active `Color` (see `getColorVars`). That is why the
 * strings below never name a palette: the same four lines serve all six.
 *
 * The palettes are solid, so dark mode is a *shade* change, never a token
 * change — the fill walks down to 950 and the text walks up to 200/300/400.
 */
export const TONE_VARIANTS: Record<ToneVariant, string> = {
  soft: 'bg-(--color-50) text-(--color-700) border-(--color-100) dark:bg-(--color-950) dark:text-(--color-200) dark:border-(--color-800)',
  solid: 'bg-(--color-500) text-on-brand border-(--color-500) dark:bg-(--color-600) dark:border-(--color-600)',
  outline: 'bg-transparent text-(--color-700) border-(--color-300) dark:text-(--color-300) dark:border-(--color-800)',
  ghost: 'bg-transparent text-(--color-600) border-transparent dark:text-(--color-400)',
};

/**
 * `neutral` is the base family, not a hue — a neutral chip should sit on the
 * surface ladder with everything else rather than bottom out at neutral-950.
 * So it maps to the semantic tokens, which already flip on their own and need
 * no `dark:` variant at all.
 */
export const NEUTRAL_TONE_VARIANTS: Record<ToneVariant, string> = {
  soft: 'bg-panel-hover text-ink border-edge',
  solid: 'bg-panel-inverse text-ink-inverse border-panel-inverse',
  outline: 'bg-transparent text-ink border-edge-strong',
  ghost: 'bg-transparent text-ink-secondary border-transparent',
};

export interface ToneConfig {
  classes?: string;
  color?: Color | '';
  variant?: ToneVariant;
  /** Adds the `border` width. The variants only ever set border-*colour*. */
  bordered?: boolean;
}

export const TONE_CONFIG = new InjectionToken<ToneConfig>('TONE_CONFIG');

export const TONE_DEFAULTS: ToneConfig = {
  classes: '',
  color: 'neutral',
  variant: 'soft',
  bordered: false,
};

export function provideTone(config: Partial<ToneConfig> = {}): Provider[] {
  const merged: ToneConfig = { ...TONE_DEFAULTS, ...config };
  return [{ provide: TONE_CONFIG, useValue: merged }];
}
