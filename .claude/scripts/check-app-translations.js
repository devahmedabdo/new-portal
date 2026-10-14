/**
 * Every translation key the factory app references, checked against both bundles.
 *
 * A key that is in neither bundle renders as its raw dotted path — `factory.recipes.title`
 * printed on the screen. A key in only ONE bundle is worse: it reads correctly in the
 * language it was written for, and shows the raw path only to the other half of the
 * users, which is exactly the half nobody is testing in.
 *
 * Neither failure throws, logs, or breaks a build. Same family as the icon checker.
 *
 *   node .claude/scripts/check-app-translations.js
 *
 * ## What it can and cannot see
 *
 * Static keys only: `t('factory.recipes.title')` and `[labelKey]="'…'"`. A key built at
 * runtime — `t('factory.machineType.' + row.machineType)` — is reported separately as a
 * PREFIX, with the bundle's children of that prefix listed, because whether it resolves
 * depends on data this script cannot see. Those are checked by eye against the enum.
 */

const fs = require('fs');
const path = require('path');

const APP = 'D:/Front-End/Front Apps/projects/factory/src/app';
const I18N = 'D:/Front-End/Front Apps/projects/factory/public/i18n';

// A key looks like `a.b.c` — at least one dot, no spaces, and not a file path.
const KEY = /^[a-zA-Z][a-zA-Z0-9_]*(\.[a-zA-Z][a-zA-Z0-9_]*)+$/;

/** Every string passed to `t(...)`, or to a `*Key`/`*key` property or input. */
const PATTERNS = [
  /\bt\(\s*'([^']+)'/g,
  /\btranslate\(\s*'([^']+)'/g,
  /(?:labelKey|titleKey|messageKey|descriptionKey|badgeKey|successToastKey|restoredToastKey|placeholder)\s*[:=]\s*'([^']+)'/g,
];

/** A runtime-built key: `t('factory.machineType.' + x)`. */
const PREFIX = /\bt\(\s*'([^']*\.)'\s*\+/g;

function walk(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, out);
    else if (/\.(ts|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function get(bundle, key) {
  return key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), bundle);
}

const ar = JSON.parse(fs.readFileSync(path.join(I18N, 'ar.json'), 'utf8'));
const en = JSON.parse(fs.readFileSync(path.join(I18N, 'en.json'), 'utf8'));

const files = walk(APP);
const keys = new Map(); // key -> Set(file)
const prefixes = new Map();

for (const file of files) {
  const source = fs.readFileSync(file, 'utf8');
  const rel = path.relative(APP, file).replace(/\\/g, '/');

  for (const pattern of PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const key = match[1];
      if (!KEY.test(key)) continue;
      if (!keys.has(key)) keys.set(key, new Set());
      keys.get(key).add(rel);
    }
  }

  for (const match of source.matchAll(PREFIX)) {
    const prefix = match[1].replace(/\.$/, '');
    if (!prefixes.has(prefix)) prefixes.set(prefix, new Set());
    prefixes.get(prefix).add(rel);
  }
}

const missing = [];
const oneSided = [];

for (const [key, where] of [...keys].sort(([a], [b]) => a.localeCompare(b))) {
  const inAr = typeof get(ar, key) === 'string';
  const inEn = typeof get(en, key) === 'string';
  if (!inAr && !inEn) missing.push([key, where]);
  else if (!inAr || !inEn) oneSided.push([key, where, inAr ? 'en' : 'ar']);
}

const prefixMissing = [];
for (const [prefix, where] of [...prefixes].sort(([a], [b]) => a.localeCompare(b))) {
  const arNode = get(ar, prefix);
  const enNode = get(en, prefix);
  const arKeys = arNode && typeof arNode === 'object' ? Object.keys(arNode) : [];
  const enKeys = enNode && typeof enNode === 'object' ? Object.keys(enNode) : [];
  if (!arKeys.length || !enKeys.length) prefixMissing.push([prefix, where, arKeys, enKeys]);
}

console.log(`${keys.size} static translation keys referenced across the factory app`);
console.log(`${prefixes.size} runtime-built key prefixes`);

if (missing.length) {
  console.log(`\nMISSING from BOTH bundles (${missing.length}):`);
  for (const [key, where] of missing) {
    console.log(`  ${key}`);
    for (const file of [...where].sort()) console.log(`      ${file}`);
  }
}

if (oneSided.length) {
  console.log(`\nMISSING from ONE bundle (${oneSided.length}) — renders the raw key to half the users:`);
  for (const [key, where, absent] of oneSided) {
    console.log(`  ${key}  (absent from ${absent}.json)`);
    for (const file of [...where].sort()) console.log(`      ${file}`);
  }
}

if (prefixMissing.length) {
  console.log(`\nRUNTIME PREFIXES with no children (${prefixMissing.length}):`);
  for (const [prefix, where, arKeys, enKeys] of prefixMissing) {
    console.log(`  ${prefix}.*   ar: ${arKeys.length}, en: ${enKeys.length}`);
    for (const file of [...where].sort()) console.log(`      ${file}`);
  }
}

if (!missing.length && !oneSided.length && !prefixMissing.length) {
  console.log('\nOK — every referenced key resolves in both bundles.');
}

process.exitCode = missing.length || oneSided.length || prefixMissing.length ? 1 : 0;
