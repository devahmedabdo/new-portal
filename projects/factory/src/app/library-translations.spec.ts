/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import arBundle from '../../public/i18n/ar.json';
import enBundle from '../../public/i18n/en.json';

/**
 * Every translation key the shared LIBRARIES render exists in this app's bundle.
 *
 * ## Why this guard exists
 *
 * A missing key renders as the key itself — `report.total` in the middle of a
 * table footer. No error, no console warning beyond a line nobody is watching,
 * nothing in a build or a type-check. It reads as a half-finished screen.
 *
 * And the blind spot is specific: this app owns `public/i18n/*.json`, but the
 * strings are asked for by templates inside the `@space/*` packages, which no
 * app-level check ever looks at. `icon-names.spec.ts` has exactly the same
 * shape and exactly the same gap — it globs `./**\/*.html` under the app and
 * never the libraries.
 *
 * It has now bitten once. `<app-data-table>` renders its totals footer label
 * from `report.total`, and the factory bundle had no `report` namespace at all
 * — invisible until the first factory screen used a totals footer, which was
 * the supplier quality report, long after the table itself shipped.
 *
 * ## It reads the keys each package declares
 *
 * The libraries live in their own workspace (`space-libs`) and arrive here
 * built, so their templates are not on disk to scan. Instead each package
 * ships `i18n-keys.json`: the keys its templates ask for LITERALLY —
 * `t('key')` and `'key' | transloco` — written by the libraries' build from
 * the templates themselves (`space-libs/tools/i18n-keys.mjs`, which also owns
 * the rules on what counts). A composed key such as
 * `t('factory.stockSource.' + row.source)` is not in it, because a checker that
 * guessed at the expression would fail on every conditional label.
 */

interface KeyManifest {
  package: string;
  keys: Record<string, string[]>;
}

/**
 * Every installed @space package's manifest. `exhaustive` because Vite's glob
 * skips `node_modules` without it.
 */
const MANIFESTS = import.meta.glob('/node_modules/@space/*/i18n-keys.json', {
  import: 'default',
  eager: true,
  exhaustive: true,
}) as Record<string, KeyManifest>;

/** Each key, with the package template that asks for it. */
function collectKeys(): Map<string, string[]> {
  const found = new Map<string, string[]>();

  for (const manifest of Object.values(MANIFESTS)) {
    for (const [key, templates] of Object.entries(manifest.keys)) {
      const where = found.get(key) ?? [];
      where.push(...templates.map((template) => `${manifest.package}/${template}`));
      found.set(key, where);
    }
  }

  return found;
}

/** Walks `a.b.c` into the bundle. */
function resolve(bundle: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<any>((node, part) => (node == null ? undefined : node[part]), bundle);
}

describe('the libraries ask for strings this app actually has', () => {
  const keys = collectKeys();

  /*
   * A sanity check on the scanner itself.
   *
   * If the glob stops matching — the packages not installed, a manifest
   * renamed, a build that stopped writing it — this file would silently pass
   * by finding nothing, which is the failure mode a checker must not have.
   */
  it('finds keys to check at all', () => {
    expect(Object.keys(MANIFESTS).length).toBeGreaterThan(0);
    expect(keys.size).toBeGreaterThan(5);
    expect([...keys.keys()]).toContain('report.total');
  });

  it('has every one of them in the Arabic bundle', () => {
    const missing = [...keys.entries()]
      .filter(([key]) => typeof resolve(arBundle, key) !== 'string')
      .map(([key, where]) => `${key}  ← ${where[0]}`);

    expect(missing).toEqual([]);
  });

  /*
   * Both bundles, because a key present in one and absent in the other is a
   * screen that works until somebody switches language.
   */
  it('has every one of them in the English bundle', () => {
    const missing = [...keys.entries()]
      .filter(([key]) => typeof resolve(enBundle, key) !== 'string')
      .map(([key, where]) => `${key}  ← ${where[0]}`);

    expect(missing).toEqual([]);
  });
});
