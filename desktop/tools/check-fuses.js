// @ts-check
'use strict';

/**
 * Reads the fuses back out of the built executable and checks each one is
 * what `build.electronFuses` in package.json asks for.
 *
 *   npm run dist:dir   then   npm run fuses
 *
 * Fuses are flipped inside the binary at packaging time, so a build that
 * silently skipped them looks exactly like one that did not. This is the only
 * way to know.
 */

const fs = require('node:fs');
const path = require('node:path');
const { getCurrentFuseWire, FuseV1Options } = require('@electron/fuses');

const ENABLE = 49;
const DISABLE = 48;

/** package.json option name → the fuse it sets. */
const OPTIONS = {
  runAsNode: FuseV1Options.RunAsNode,
  enableCookieEncryption: FuseV1Options.EnableCookieEncryption,
  enableNodeOptionsEnvironmentVariable: FuseV1Options.EnableNodeOptionsEnvironmentVariable,
  enableNodeCliInspectArguments: FuseV1Options.EnableNodeCliInspectArguments,
  enableEmbeddedAsarIntegrityValidation: FuseV1Options.EnableEmbeddedAsarIntegrityValidation,
  onlyLoadAppFromAsar: FuseV1Options.OnlyLoadAppFromAsar,
  loadBrowserProcessSpecificV8Snapshot: FuseV1Options.LoadBrowserProcessSpecificV8Snapshot,
  grantFileProtocolExtraPrivileges: FuseV1Options.GrantFileProtocolExtraPrivileges,
};

async function main() {
  const root = path.join(__dirname, '..');
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const exe = process.argv[2] ?? path.join(root, 'release', 'win-unpacked', `${pkg.build.productName}.exe`);
  if (!fs.existsSync(exe)) {
    console.error(`No build at ${exe} — run \`npm run dist:dir\` first.`);
    process.exit(2);
  }

  const wire = await getCurrentFuseWire(exe);
  let wrong = 0;
  for (const [name, wanted] of Object.entries(pkg.build.electronFuses ?? {})) {
    const fuse = OPTIONS[/** @type {keyof typeof OPTIONS} */ (name)];
    if (fuse === undefined) continue;
    const actual = wire[fuse];
    const ok = actual === (wanted ? ENABLE : DISABLE);
    if (!ok) wrong++;
    console.log(`${ok ? 'PASS' : 'FAIL'}  ${name} = ${wanted}${ok ? '' : ` (the binary has ${actual === ENABLE ? 'true' : actual === DISABLE ? 'false' : actual})`}`);
  }
  process.exit(wrong ? 1 : 0);
}

void main();
