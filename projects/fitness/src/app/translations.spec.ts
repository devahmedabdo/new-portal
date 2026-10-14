/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

import ar from '../../public/i18n/ar.json';
import en from '../../public/i18n/en.json';
import { BACKUP_COLLECTIONS, BackupProblem } from './core/backup/backup';
import { MEAL_TYPES } from './core/stores/meals.store';
import { ACTIVITY_FACTORS } from './core/nutrition/targets';
import { FOOD_UNITS } from './modules/foods/food-form-modal';
import { MEASUREMENT_FIELDS } from './core/stores/measurements.store';
import { REPORT_RANGES } from './core/reports/report';

/**
 * Every string the app asks for exists, in both languages.
 *
 * A missing key renders as the key itself — `fit.alerts.over` where the
 * "stop eating carbs" warning should be — and nothing fails: no build error,
 * no type error. This reads the app's own sources for every key written out
 * literally, adds the families that are built at run time (`'fit.units.' +
 * unit`), and checks both bundles.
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

/** Quoted strings that are whole keys — `'fit.meal.saved'`, not the prefix `'fit.units.'`. */
function literalKeys(): Set<string> {
  const keys = new Set<string>();
  for (const source of Object.values(SOURCES)) {
    for (const [, key] of source.matchAll(/'((?:fit|app|common)\.[\w.]*\w)'/g)) keys.add(key);
  }
  return keys;
}

/** Keys assembled at run time, family by family. */
const DYNAMIC_KEYS = [
  ...MEAL_TYPES.map((type) => `fit.mealTypes.${type}`),
  ...[...FOOD_UNITS, 'kcal', 'gShort'].map((unit) => `fit.units.${unit}`),
  ...['calories', 'protein', 'carbs', 'fat'].map((macro) => `fit.macros.${macro}`),
  ...Object.keys(ACTIVITY_FACTORS).map((level) => `fit.activity.${level}`),
  ...['lose', 'maintain', 'gain', 'muscle'].map((goal) => `fit.goals.${goal}`),
  ...['over', 'reached', 'near', 'short'].map((level) => `fit.alerts.${level}`),
  ...['over', 'reached', 'near'].map((level) => `fit.meal.impact.${level}`),
  ...['met', 'short', 'left', 'near', 'reached', 'over', 'noTarget'].map((level) => `fit.status.${level}`),
  ...['noKey', 'offline', 'badKey', 'quota', 'notFood', 'failed'].map((reason) => `fit.ai.errors.${reason}`),
  ...MEASUREMENT_FIELDS.map(({ key }) => `fit.body.fields.${key}`),
  ...MEASUREMENT_FIELDS.map(({ unit }) => `fit.body.units.${unit}`),
  ...REPORT_RANGES.map((range) => `fit.report.ranges.${range}`),
  ...['protein', 'carbs', 'fat'].map((macro) => `fit.report.macros.${macro}`),
  ...['noLog', 'underLimit', 'overLimit', 'onTarget', 'goalMet', 'goalShort'].map((verdict) => `fit.report.chart.${verdict}`),
  ...BACKUP_COLLECTIONS.map((name) => `fit.backup.collections.${name}`),
  ...(['notJson', 'notBackup', 'newer'] satisfies BackupProblem[]).map((problem) => `fit.backup.problems.${problem}`),
];

function missingIn(bundle: unknown, keys: Iterable<string>): string[] {
  return [...keys].filter((key) => typeof resolve(bundle, key) !== 'string').sort();
}

describe('the translation bundles', () => {
  const keys = literalKeys();

  it('finds keys to check at all', () => {
    // A scanner that silently matched nothing would pass everything below.
    expect(keys.size).toBeGreaterThan(80);
    expect(keys).toContain('fit.meal.saved');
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
