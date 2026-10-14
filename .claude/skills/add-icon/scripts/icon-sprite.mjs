#!/usr/bin/env node
/**
 * Helper for the `add-icon` skill: search the local sprite, pull a Hugeicons
 * stroke-rounded icon, and validate the sprite file.
 *
 *   node .claude/skills/add-icon/scripts/icon-sprite.mjs search <query>
 *   node .claude/skills/add-icon/scripts/icon-sprite.mjs list [cat]
 *   node .claude/skills/add-icon/scripts/icon-sprite.mjs remote-search <query>
 *   node .claude/skills/add-icon/scripts/icon-sprite.mjs fetch <hugeicons-name> --id <id> --cat <cat> [--ltr]
 *   node .claude/skills/add-icon/scripts/icon-sprite.mjs check
 */
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// The sprite's source lives in the libraries workspace beside this one
// (D:/Front-End/space-libs); the apps receive it inside the @space/ui package.
const SPRITE = fileURLToPath(
  new URL('../../../../../space-libs/projects/space-ui/assets/icons/icons.svg', import.meta.url),
);
const PKG = '@hugeicons/core-free-icons';
const CDN = `https://cdn.jsdelivr.net/npm/${PKG}`;

const read = () => readFileSync(SPRITE, 'utf8');
const entries = (src = read()) =>
  [...src.matchAll(/<(svg|symbol)\s([^>]*?)id="([^"]+)"([^>]*)>/g)].map((m) => ({
    tag: m[1],
    id: m[3],
    attrs: m[2] + m[4],
    cat: (m[2] + m[4]).match(/cat="([^"]+)"/)?.[1] ?? '',
    ltr: /dir="ltr"/.test(m[2] + m[4]),
    index: m.index,
  }));

/** hugeicons slug -> module file name: shopping-cart-01 -> ShoppingCart01Icon */
const moduleName = (slug) =>
  slug
    .replace(/-stroke-rounded$/, '')
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((p) => p[0].toUpperCase() + p.slice(1))
    .join('') + 'Icon';

const kebab = (s) => s.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase());

async function catalog() {
  const cache = join(tmpdir(), 'hugeicons-catalog.json');
  if (existsSync(cache)) return JSON.parse(readFileSync(cache, 'utf8'));
  const meta = await (await fetch(`https://data.jsdelivr.com/v1/packages/npm/${PKG}`)).json();
  const res = await fetch(
    `https://data.jsdelivr.com/v1/packages/npm/${PKG}@${meta.tags.latest}?structure=flat`,
  );
  const names = (await res.json()).files
    .map((f) => f.name)
    .filter((n) => n.startsWith('/dist/esm/') && n.endsWith('Icon.js'))
    .map((n) => n.slice('/dist/esm/'.length, -'Icon.js'.length));
  mkdirSync(tmpdir(), { recursive: true });
  writeFileSync(cache, JSON.stringify(names));
  return names;
}

/** Build a sprite entry from the Hugeicons element tuples. */
function toSprite(nodes, { id, cat, ltr }) {
  const children = nodes.map(([tag, props]) => {
    const attrs = Object.entries(props)
      .filter(([k]) => k !== 'key')
      .map(([k, v]) => [kebab(k), String(v)]);
    return { tag, attrs };
  });
  // Hoist presentation attributes every child shares.
  const shared = [];
  for (const name of ['fill', 'stroke', 'stroke-width', 'stroke-linecap', 'stroke-linejoin']) {
    const values = children.map((c) => c.attrs.find(([k]) => k === name)?.[1]);
    if (values[0] !== undefined && values.every((v) => v === values[0])) {
      shared.push([name, values[0]]);
      children.forEach((c) => (c.attrs = c.attrs.filter(([k]) => k !== name)));
    }
  }
  if (!shared.some(([k]) => k === 'fill')) shared.unshift(['fill', 'none']);
  const head = [
    `id="${id}"`,
    `cat="${cat}"`,
    ...(ltr ? ['dir="ltr"'] : []),
    'viewBox="0 0 24 24"',
    'color="currentColor"',
    ...shared.map(([k, v]) => `${k}="${v}"`),
  ].join(' ');
  const body = children
    .map((c) => `    <${c.tag} ${c.attrs.map(([k, v]) => `${k}="${v}"`).join(' ')}/>`)
    .join('\n');
  return `  <svg ${head}>\n${body}\n  </svg>`;
}

const [cmd, ...rest] = process.argv.slice(2);
const flag = (name) => {
  const i = rest.indexOf(`--${name}`);
  return i === -1 ? undefined : rest[i + 1];
};

switch (cmd) {
  case 'search': {
    const q = new RegExp(rest[0] ?? '', 'i');
    const hits = entries().filter((e) => q.test(e.id) || q.test(e.cat));
    hits.forEach((e) => console.log(`${e.id.padEnd(24)} cat=${e.cat}${e.ltr ? ' dir=ltr' : ''}`));
    console.log(`\n${hits.length} match(es) in ${SPRITE}`);
    break;
  }
  case 'list': {
    const all = entries();
    const cats = [...new Set(all.map((e) => e.cat))].sort();
    if (rest[0]) {
      all.filter((e) => e.cat === rest[0]).forEach((e) => console.log(e.id));
    } else {
      cats.forEach((c) => console.log(`${c.padEnd(12)} ${all.filter((e) => e.cat === c).length}`));
    }
    break;
  }
  case 'remote-search': {
    const q = new RegExp(rest[0] ?? '', 'i');
    const names = await catalog();
    const hits = names.filter((n) => q.test(kebab(n).replace(/^-/, '')));
    hits.slice(0, 40).forEach((n) => console.log(kebab(n).replace(/^-/, '').replace(/-icon$/, '')));
    console.log(`\n${hits.length} match(es) in ${PKG} (showing ${Math.min(40, hits.length)})`);
    break;
  }
  case 'fetch': {
    const slug = rest[0];
    const id = flag('id') ?? slug;
    const cat = flag('cat');
    if (!slug || !cat) {
      console.error('usage: fetch <hugeicons-name> --id <id> --cat <cat> [--ltr]');
      process.exitCode = 1;
      break;
    }
    if (entries().some((e) => e.id === id)) {
      console.error(`id "${id}" already exists in ${SPRITE}`);
      process.exitCode = 1;
      break;
    }
    const url = `${CDN}/dist/esm/${moduleName(slug)}.js`;
    const res = await fetch(url);
    if (!res.ok) {
      await res.body?.cancel();
      console.error(`not found: ${url}\ntry: remote-search ${slug.split('-')[0]}`);
      process.exitCode = 1;
      break;
    }
    const src = await res.text();
    const literal = src.slice(src.indexOf('['), src.lastIndexOf(']') + 1);
    const nodes = new Function(`return ${literal}`)();
    console.log(toSprite(nodes, { id, cat, ltr: rest.includes('--ltr') }));
    break;
  }
  case 'check': {
    const src = read();
    const all = entries(src);
    const problems = [];
    const seen = new Map();
    for (const e of all) {
      if (seen.has(e.id)) problems.push(`duplicate id "${e.id}"`);
      seen.set(e.id, true);
      if (!e.cat) problems.push(`missing cat on "${e.id}"`);
      if (!/viewBox="/.test(e.attrs)) problems.push(`missing viewBox on "${e.id}"`);
      if (/\s(width|height)="/.test(e.attrs)) problems.push(`width/height on "${e.id}" (strip them)`);
    }
    const hex = [...src.matchAll(/(?:stroke|fill)="(#[0-9A-Fa-f]{3,8})"/g)];
    if (hex.length) problems.push(`${hex.length} hardcoded color(s): use currentColor`);
    console.log(`${all.length} icons, ${new Set(all.map((e) => e.cat)).size} categories`);
    problems.forEach((p) => console.log(`  ! ${p}`));
    console.log(problems.length ? `\n${problems.length} problem(s)` : '\nno problems');
    break;
  }
  default:
    console.log(readFileSync(new URL(import.meta.url), 'utf8').split('*/')[0].split('/**')[1]);
}
