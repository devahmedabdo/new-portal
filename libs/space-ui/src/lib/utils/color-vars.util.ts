// libs/space-ui/src/lib/utils/color-vars.util.ts
import type { Color } from '../interfaces/colors';

const SHADES = [
  '50', '100', '200', '300', '400',
  '500', '600', '700', '800', '900', '950',
] as const;

/**
 * Scopes a palette to an element as `--color-50 … --color-950`, so component
 * templates and SCSS can stay colour-agnostic (`bg-(--color-50)`) instead of
 * branching on which of the six `Color`s is active.
 *
 * The scales are solid — identical in light and dark — so a consumer that
 * needs a different shade after dark picks it explicitly: `dark:bg-(--color-950)`.
 */
export function getColorVars(color: Color | ''): Record<string, string> {
  if (!color) return {};
  return SHADES.reduce(
    (acc, shade) => ({ ...acc, [`--color-${shade}`]: `var(--color-${color}-${shade})` }),
    {}
  );
}
