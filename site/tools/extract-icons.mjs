// node tools/extract-icons.mjs — the landing's icons, taken from the app's own sprite
// (space-libs/projects/space-ui/assets/icons/icons.svg, 150 kB) so they are the SAME drawings
// the product shows, into a sprite of only these (public/icons.svg, a few kB).
// Add an id here and run it again; nothing else reads the big sprite.
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ICONS = [
  'whatsapp', 'cpu', 'link', 'wallet', 'pie-chart', 'users', 'file-text', 'history', 'print', 'lang',
  'cloud-upload', 'cloud-download', 'server', 'pc', 'lock-password', 'check-mark', 'circle-check', 'calendar',
  'flask', 'clock-alert', 'sparkles', 'badge-check', 'settings', 'database', 'network', 'store', 'bills',
  'chart-up', 'qr-code', 'certificate', 'xls',
];

const here = dirname(fileURLToPath(import.meta.url));
const source = readFileSync(join(here, '../../../space-libs/projects/space-ui/assets/icons/icons.svg'), 'utf8');

const symbols = ICONS.map((id) => {
  // Each icon is a nested <svg id="…"> with no <svg> inside it: the first </svg> closes it.
  // An icon is a nested <svg> or a <symbol>, and its id is not always the first attribute.
  const match = source.match(new RegExp(`<(svg|symbol)\\b([^>]*\\bid="${id}"[^>]*)>([\\s\\S]*?)</\\1>`));
  if (!match) throw new Error(`no icon "${id}" in the app's sprite`);
  match.splice(1, 1); // the tag's name, kept only to close it
  const attrs = match[1]
    .replace(/\s*\bid="[^"]*"/, '')
    .replace(/\s*\bcat="[^"]*"/, '')
    .replace(/\s*\bcolor="[^"]*"/, '')
    .replace(/\s+/g, ' ')
    .trim();
  return `<symbol id="${id}" ${attrs}>${match[2].replace(/\s+/g, ' ').trim()}</symbol>`;
});

writeFileSync(
  join(here, '../public/icons.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" style="display:none">\n${symbols.join('\n')}\n</svg>\n`,
);
console.log(`${symbols.length} icons → public/icons.svg`);
