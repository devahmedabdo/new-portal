/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import ar from '../../public/i18n/ar.json';
import en from '../../public/i18n/en.json';
import { ACTIVITY_KINDS, FOUND_IN, PLAYER_FAILURES, SOCKET_ERRORS, VIDEO_KINDS } from './party/party-keys';

/**
 * Every string the app asks for exists, in both languages.
 *
 * A missing key renders as the key itself — `party.room.tapToWatch` where
 * "Tap to watch with the others" should be — and nothing fails: no build
 * error, no type error. This reads the app's own sources for every key written
 * out literally, adds the families built at run time (`'party.kinds.' + kind`),
 * and checks both bundles.
 */

const SOURCES = import.meta.glob(['./**/*.ts', './**/*.html', '!./**/*.spec.ts'], {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** The libraries' own template keys (see space-libs/tools/i18n-keys.mjs). */
const MANIFESTS = import.meta.glob('/node_modules/@space/*/i18n-keys.json', {
  import: 'default',
  eager: true,
  exhaustive: true,
}) as Record<string, { package: string; keys: Record<string, string[]> }>;

const resolve = (bundle: unknown, key: string): unknown =>
  key.split('.').reduce<any>((node, part) => (node == null ? undefined : node[part]), bundle);

const flatten = (node: Record<string, unknown>, prefix = ''): string[] =>
  Object.entries(node).flatMap(([k, v]) =>
    v && typeof v === 'object' ? flatten(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
  );

/** Quoted strings that are whole keys — `'party.home.create'`, not the prefix `'party.kinds.'`. */
function literalKeys(): Set<string> {
  const keys = new Set<string>();
  for (const source of Object.values(SOURCES)) {
    for (const [, key] of source.matchAll(/'((?:party|app|common|errors)\.[\w.]*\w)'/g)) keys.add(key);
  }
  return keys;
}

/** Keys assembled at run time, family by family. */
const DYNAMIC_KEYS = [
  ...PLAYER_FAILURES.map((failure) => `party.player.${failure}`),
  ...SOCKET_ERRORS.map((error) => `party.errors.${error}`),
  ...ACTIVITY_KINDS.map((kind) => `party.activity.${kind}`),
  ...VIDEO_KINDS.map((kind) => `party.kinds.${kind}`),
  ...FOUND_IN.map((place) => `party.foundIn.${place}`),
];

function missingIn(bundle: unknown, keys: Iterable<string>): string[] {
  return [...keys].filter((key) => typeof resolve(bundle, key) !== 'string').sort();
}

describe('the translation bundles', () => {
  const keys = literalKeys();

  it('finds keys to check at all', () => {
    // A scanner that silently matched nothing would pass everything below.
    expect(keys.size).toBeGreaterThan(60);
    expect(keys).toContain('party.home.create');
  });

  it('has every literal key in Arabic and in English', () => {
    expect(missingIn(ar, keys)).toEqual([]);
    expect(missingIn(en, keys)).toEqual([]);
  });

  it('has every run-time key in Arabic and in English', () => {
    expect(missingIn(ar, DYNAMIC_KEYS)).toEqual([]);
    expect(missingIn(en, DYNAMIC_KEYS)).toEqual([]);
  });

  it('has the same keys in both languages', () => {
    const arKeys = flatten(ar as Record<string, unknown>).sort();
    const enKeys = flatten(en as Record<string, unknown>).sort();
    expect(arKeys).toEqual(enKeys);
  });

  it('has every key the @space packages it uses ask for', () => {
    const used = new Set<string>();
    for (const source of Object.values(SOURCES)) {
      for (const [, pkg] of source.matchAll(/from '(@space\/[\w-]+)/g)) used.add(pkg);
    }
    const libraryKeys = Object.values(MANIFESTS)
      .filter((manifest) => used.has(manifest.package))
      .flatMap((manifest) => Object.keys(manifest.keys));

    expect(Object.keys(MANIFESTS).length).toBeGreaterThan(0);
    expect(missingIn(ar, libraryKeys)).toEqual([]);
    expect(missingIn(en, libraryKeys)).toEqual([]);
  });
});
