import { describe, expect, it } from 'vitest';

/**
 * A colour SCALE used without a shade — `bg-primary`, `text-success`,
 * `border-error` — draws nothing at all.
 *
 * The theme (`@space/ui/styles/tokens.css`) defines these scales only as
 * shades, `--color-primary-50` … `--color-primary-950`, and Tailwind generates
 * a utility only for a colour the theme names. So `bg-primary` compiles to no
 * rule: no error, no warning, `ng build` passes, and the element is simply
 * transparent. The restore and move-online progress bars shipped that way —
 * the "3,300 / 5,683" beneath them counted up over an empty track.
 *
 * Use a shade (`bg-primary-500`), or a semantic token that IS defined without
 * one (`bg-edge`, `text-ink-secondary`, `bg-brand`, `bg-panel`).
 */

// The scales `tokens.css` defines by shade (every `--color-<scale>-500`).
const SCALES = ['primary', 'secondary', 'success', 'error', 'warning', 'info', 'neutral'];
const PROPERTIES = ['bg', 'text', 'border', 'ring', 'outline', 'divide', 'fill', 'stroke', 'from', 'via', 'to', 'accent', 'caret', 'decoration'];

// A class token, after any variants (`dark:`, `hover:`) and `!`; also the
// `[class.bg-primary]` form, where the name ends at `]`.
const UNSHADED = new RegExp(
  `(?<![\\w-])(?:[a-z-]+:)*!?(?:${PROPERTIES.join('|')})-(?:${SCALES.join('|')})(?![\\w-])`,
  'g',
);

// Read at build time — see `factory/.../filter-controls.spec.ts` for why a glob and not `node:fs`.
const SOURCES = (import.meta as any).glob(['./**/*.html', './**/*.ts', '!./**/*.spec.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('theme colours', () => {
  it('no template or class list uses a colour scale without a shade', () => {
    const offenders = Object.entries(SOURCES).flatMap(([path, text]) =>
      text.split('\n').flatMap((line, i) => (line.match(UNSHADED) ?? []).map((cls) => `${path}:${i + 1}  ${cls}`)),
    );
    expect(offenders, 'These classes compile to nothing — add a shade (`-500`):\n' + offenders.join('\n')).toEqual([]);
  });

  it('the scan finds what it should', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(100);
    expect(Object.keys(SOURCES).some((path) => path.endsWith('data-restore-page.html'))).toBe(true);
    for (const bad of ['bg-primary', 'dark:!text-success', '[class.border-error]', 'hover:bg-warning/50']) {
      expect(bad.match(UNSHADED), bad).not.toBeNull();
    }
    for (const fine of ['bg-primary-500', 'text-ink-secondary', 'bg-edge', 'text-success-700', 'lis.primary', 'border-primary-500']) {
      expect(fine.match(UNSHADED), fine).toBeNull();
    }
  });
});
