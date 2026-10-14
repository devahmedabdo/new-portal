/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

/**
 * Every icon name a template asks for exists in the shared sprite.
 *
 * ## Why this guard exists
 *
 * `<sa-icon icon="…">` renders `<use href="#name">` against one sprite. A name
 * that is not in it renders **nothing** — no error, no console warning, no
 * failed request, and nothing in a build or a type-check. The button keeps its
 * hit area and its tooltip and simply has no glyph, which reads as a styling
 * problem rather than a typo.
 *
 * That is the same silent-registry shape `app.config.spec.ts` already guards
 * for `<sa-select api="…">`, and it has now bitten once: a card was written with
 * `title_icon="box"`, which is an **empty-state illustration** rather than an
 * icon — a real name, in the wrong vocabulary, that this file would have caught
 * and nothing else did.
 *
 * ## It scans the attributes that actually reach the sprite
 *
 * `icon`, `title_icon` and `icon_end` — the three literal spellings across
 * `sa-icon`, `sa-btn`, `sa-card` and `sa-kpi`. Bound forms (`[icon]="…"`) are
 * skipped on purpose: their value is an expression, and a checker that guessed
 * at it would produce false failures on every conditional icon in the app.
 */

/** Every template in the app, as raw text. */
const TEMPLATES = import.meta.glob('./**/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/**
 * The sprite itself, read rather than described — from the installed
 * `@space/ui` package, which is exactly the file `angular.json` copies into
 * the build. `exhaustive` because Vite's glob skips `node_modules` without it.
 */
const SPRITE = import.meta.glob('/node_modules/@space/ui/assets/icons/icons.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
  exhaustive: true,
}) as Record<string, string>;

/**
 * Names the sprite defines.
 *
 * From `id="…"` on its symbols — the same attribute `<use href="#name">`
 * resolves against, so this cannot drift from what the browser will do.
 */
function spriteNames(): Set<string> {
  const svg = Object.values(SPRITE)[0] ?? '';
  return new Set([...svg.matchAll(/id="([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
}

/** The literal icon names templates ask for, and where each came from. */
function usedIconNames(): Map<string, string[]> {
  const used = new Map<string, string[]>();

  for (const [path, html] of Object.entries(TEMPLATES)) {
    // Unbound only: `[icon]="expr"` has no literal name to check.
    for (const match of html.matchAll(
      /(?<!\[)\b(?:icon|title_icon|icon_end)="([A-Za-z0-9_-]+)"/g,
    )) {
      const name = match[1];
      const where = used.get(name) ?? [];
      where.push(path);
      used.set(name, where);
    }
  }

  return used;
}

describe('every icon a template names exists in the sprite', () => {
  it('finds the templates and the sprite at all', () => {
    /*
     * A positive control, and it is not decoration.
     *
     * If the scan silently found nothing — a moved sprite, a renamed attribute,
     * a glob that stopped matching — the real assertion below would pass while
     * testing precisely nothing. That is the failure this file exists to
     * prevent, so it must not be the failure this file has.
     */
    expect(Object.keys(TEMPLATES).length).toBeGreaterThan(20);
    expect(usedIconNames().size).toBeGreaterThan(20);
    expect(spriteNames().size).toBeGreaterThan(50);
  });

  it('has no template asking for an icon the sprite does not define', () => {
    const defined = spriteNames();

    const missing = [...usedIconNames().entries()]
      .filter(([name]) => !defined.has(name))
      // Named with the file, so the fix is a lookup rather than a hunt.
      .map(([name, where]) => `${name}  (${where[0]})`)
      .sort();

    expect(missing).toEqual([]);
  });
});
