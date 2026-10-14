/**
 * Every icon name the factory app references, checked against the sprite.
 *
 * An icon that is not in the sprite renders BLANK — no error, no warning, no
 * build failure. So this is the only way to know, and it is worth running after
 * building any screen.
 */
const fs = require('fs');
const path = require('path');

const APP = 'D:/Front-End/Front Apps/projects/factory/src/app';
const SPRITE = 'D:/Front-End/space-libs/projects/space-ui/assets/icons/icons.svg';

const used = new Map();

function record(name, file) {
  const rel = path.relative(APP, file).split(path.sep).join('/');
  if (!used.has(name)) used.set(name, new Set());
  used.get(name).add(rel);
}

function walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walk(full);
      continue;
    }
    if (!/\.(ts|html)$/.test(entry.name)) continue;

    const source = fs.readFileSync(full, 'utf8');

    // icon="name"
    for (const m of source.matchAll(/\bicon="([a-z0-9-]+)"/g)) record(m[1], full);

    // icon: 'name'   (empty-state actions, sidebar entries)
    for (const m of source.matchAll(/\bicon:\s*'([a-z0-9-]+)'/g)) record(m[1], full);

    // [icon]="cond ? 'a' : 'b'" — SCOPED to the attribute.
    //
    // A bare `'a' : 'b'` pattern matches every ternary in the file and reports
    // colour names, CSS classes and grid fractions as missing icons. Twenty-two
    // false positives on the first run, which is exactly the kind of noise that
    // gets a checker ignored.
    for (const m of source.matchAll(/\[icon\]="([^"]*)"/g)) {
      for (const q of m[1].matchAll(/'([a-z0-9-]+)'/g)) record(q[1], full);
    }
  }
}

walk(APP);

const sprite = fs.readFileSync(SPRITE, 'utf8');
const have = new Set([...sprite.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));

const missing = [...used.keys()].filter((name) => !have.has(name)).sort();

console.log(`${used.size} distinct icon names referenced across the factory app`);
console.log(`${have.size} ids in the sprite`);
console.log();

if (!missing.length) {
  console.log('MISSING: none — every referenced icon exists.');
  process.exit(0);
}

console.log(`MISSING (${missing.length}):`);
for (const name of missing) {
  console.log(`  ${name}`);
  for (const file of used.get(name)) console.log(`      ${file}`);
}
process.exit(1);
