/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

/**
 * Every icon the app names exists in the shared sprite.
 *
 * `<sa-icon icon="…">` resolves against one sprite, and a name that is not in
 * it renders NOTHING — no error, no warning, just a button without a glyph.
 * Names are collected from `icon="…"` attributes and from the quoted names in
 * code (`icon: 'home'`, `[icon]="x ? 'circle-error' : …"`), then checked
 * against the sprite as installed — the file the app actually serves.
 */

const SOURCES = import.meta.glob(['./**/*.ts', './**/*.html', '!./**/*.spec.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

const SPRITE = import.meta.glob('/node_modules/@space/ui/assets/icons/icons.svg', {
  query: '?raw',
  import: 'default',
  eager: true,
  exhaustive: true,
}) as Record<string, string>;

function spriteNames(): Set<string> {
  const svg = Object.values(SPRITE)[0] ?? '';
  return new Set([...svg.matchAll(/id="([A-Za-z0-9_-]+)"/g)].map((m) => m[1]));
}

function usedIconNames(): Map<string, string> {
  const used = new Map<string, string>();
  const add = (name: string, path: string) => used.has(name) || used.set(name, path);
  for (const [path, source] of Object.entries(SOURCES)) {
    // Literal attributes: icon="plus", title_icon="fire".
    for (const [, name] of source.matchAll(/(?<![\w[-])(?:icon|title_icon)="([a-z0-9-]+)"/g)) add(name, path);
    // Bound attributes: every quoted name inside [icon]="…" — except the
    // values it is COMPARED with (`severity === 'error' ? …`), which are not icons.
    for (const [, expression] of source.matchAll(/\[icon\]="([^"]+)"/g)) {
      for (const [, name] of expression.matchAll(/(?<!===?\s*)'([a-z0-9-]+)'/g)) add(name, path);
    }
    // Names in code: { icon: 'home' }.
    for (const [, name] of source.matchAll(/\bicon: '([a-z0-9-]+)'/g)) add(name, path);
  }
  return used;
}

describe('every icon the app names exists in the sprite', () => {
  it('finds the icons and the sprite at all', () => {
    expect(usedIconNames().size).toBeGreaterThan(10);
    expect(spriteNames().size).toBeGreaterThan(100);
  });

  it('has no icon the sprite does not define', () => {
    const defined = spriteNames();
    const missing = [...usedIconNames()].filter(([name]) => !defined.has(name)).map(([name, path]) => `${name}  (${path})`);
    expect(missing).toEqual([]);
  });
});
