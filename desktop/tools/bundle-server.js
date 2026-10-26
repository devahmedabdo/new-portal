#!/usr/bin/env node
// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { verifyBundle, trustedKeys } = require('../server/bundle');

/**
 * Puts a signed server bundle INSIDE the desktop app's installer, so a
 * laboratory that downloads `Space Lab Setup.exe` has everything — the app,
 * the laboratory server, its MongoDB — and installs its server with nothing
 * but an activation key (the setup screen uses it with no media to choose):
 *
 *   node tools/bundle-server.js --bundle=<signed server bundle> --winsw=<WinSW-x64.exe>
 *   node tools/bundle-server.js --none        an installer without a server
 *   node tools/bundle-server.js --report      what the next installer will carry
 *
 * Copies into `app-bundle/server-media` (`server\` + `SpaceLabServer-WinSW.exe`,
 * the layout of installation media), which `npm run dist` packs as
 * `resources\server-media`. The bundle must verify — every file — with the
 * keys this app trusts (`server/update-keys.js`): an installer is never built
 * around a server it would itself refuse. Build the bundle first with
 * `npm run server:bundle -- … --sign-key=<the update key, from its media>`.
 */

const target = path.resolve(__dirname, '..', 'app-bundle', 'server-media');
const values = new Map(process.argv.slice(2).map((arg) => {
  const [flag, ...rest] = arg.replace(/^--/, '').split('=');
  return [flag, rest.join('=') || 'true'];
}));

/** What `target` holds now, in one line. */
function report() {
  const manifest = path.join(target, 'server', 'manifest.json');
  if (!fs.existsSync(manifest)) return 'the installer will carry NO laboratory server (media must be chosen to install one)';
  const { version, mongodb } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const winsw = fs.existsSync(path.join(target, 'SpaceLabServer-WinSW.exe'));
  return `the installer will carry the laboratory server ${version}${mongodb ? ` with MongoDB ${mongodb}` : ''}${winsw ? '' : ' — WITHOUT its service program (SpaceLabServer-WinSW.exe): installing it will be refused'}`;
}

(async () => {
  fs.mkdirSync(target, { recursive: true });
  if (values.has('report')) {
    console.log(report());
    return;
  }
  if (values.has('none')) {
    fs.rmSync(target, { recursive: true, force: true });
    fs.mkdirSync(target, { recursive: true });
    console.log(report());
    return;
  }
  const bundle = values.get('bundle');
  const winsw = values.get('winsw');
  if (!bundle || !winsw) {
    console.error('Usage: node tools/bundle-server.js --bundle=<signed server bundle> --winsw=<WinSW-x64.exe>   (or --none, --report)');
    process.exit(1);
  }
  const source = path.resolve(bundle);
  const checked = await verifyBundle(source, { keys: trustedKeys() });
  if (!checked.ok) {
    console.error(`Refused: the bundle does not verify with the keys this app trusts (${checked.reason}${'detail' in checked && checked.detail ? `: ${checked.detail}` : ''}).`);
    process.exit(1);
  }
  if (!fs.existsSync(winsw)) {
    console.error(`No service program at ${winsw}.`);
    process.exit(1);
  }
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(source, path.join(target, 'server'), { recursive: true });
  fs.copyFileSync(path.resolve(winsw), path.join(target, 'SpaceLabServer-WinSW.exe'));
  // Copied, then checked again: what the installer packs is what was verified.
  const again = await verifyBundle(path.join(target, 'server'), { keys: trustedKeys() });
  if (!again.ok) {
    fs.rmSync(target, { recursive: true, force: true });
    console.error(`Refused after copying (${again.reason}): nothing was kept.`);
    process.exit(1);
  }
  console.log(report());
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
