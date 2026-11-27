#!/usr/bin/env node
// @ts-check
'use strict';

const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const { verifyBundle, trustedKeys } = require('../server/bundle');

/**
 * WinSW 2.12.0 x64 (`WinSW-x64.exe` from github.com/winsw/winsw/releases, its
 * version info naming the v2.12.0 commit eef5bade). The release publishes no
 * digest: this one was measured on a complete, single download. A RESUMED
 * download once came out the same size with its manifest broken; Windows
 * refused to start it ("side-by-side configuration is incorrect"), so the
 * installer registered no service and the laboratory server never ran — and
 * nothing before a real install noticed. A different WinSW needs
 * `--allow-other-winsw` and is still made to start here first.
 */
const WINSW_SHA256 = '05b82d46ad331cc16bdc00de5c6332c1ef818df8ceefcd49c726553209b3a0da';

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
  const { version, mongodb, files } = JSON.parse(fs.readFileSync(manifest, 'utf8'));
  const winsw = fs.existsSync(path.join(target, 'SpaceLabServer-WinSW.exe'));
  // A LIGHT server (tools/light-bundle.js) carries only what changed since an earlier release.
  const named = Object.keys(files ?? {}).length;
  const carried = fs.readdirSync(path.join(target, 'server'), { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).length - 2;
  const light = carried < named;
  return `the installer will carry the laboratory server ${version}${light ? ` LIGHT (${carried} of ${named} files: it updates a server that has the rest, and installs none)` : mongodb ? ` with MongoDB ${mongodb}` : ''}${winsw ? '' : ' — WITHOUT its service program (SpaceLabServer-WinSW.exe): installing it will be refused'}`;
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
  // A light bundle passes too: every file it carries checked, the ones it leaves out for the server to have.
  const checked = await verifyBundle(source, { keys: trustedKeys(), allowMissing: true });
  if (!checked.ok) {
    console.error(`Refused: the bundle does not verify with the keys this app trusts (${checked.reason}${'detail' in checked && checked.detail ? `: ${checked.detail}` : ''}).`);
    process.exit(1);
  }
  if (!fs.existsSync(winsw)) {
    console.error(`No service program at ${winsw}.`);
    process.exit(1);
  }
  const digest = createHash('sha256').update(fs.readFileSync(winsw)).digest('hex');
  if (digest !== WINSW_SHA256 && !values.has('allow-other-winsw')) {
    console.error(`Refused: ${winsw} is not WinSW 2.12.0 x64 (sha256 ${digest}, expected ${WINSW_SHA256}). Download it again in one piece.`);
    process.exit(1);
  }
  // It must also START: a damaged one is stopped by Windows before it says a
  // word. With no configuration beside it, a sound WinSW says it found none.
  if (process.platform === 'win32') {
    const probe = spawnSync(winsw, ['status'], { encoding: 'utf8', timeout: 30_000, windowsHide: true });
    const said = `${probe.stdout ?? ''}${probe.stderr ?? ''}`;
    if (probe.error || !/winsw|\.xml/i.test(said)) {
      console.error(`Refused: ${winsw} does not start on this PC (${probe.error?.message ?? said.trim().slice(0, 200) ?? `exit ${probe.status}`}).`);
      process.exit(1);
    }
  }
  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  fs.cpSync(source, path.join(target, 'server'), { recursive: true });
  fs.copyFileSync(path.resolve(winsw), path.join(target, 'SpaceLabServer-WinSW.exe'));
  // Copied, then checked again: what the installer packs is what was verified.
  const again = await verifyBundle(path.join(target, 'server'), { keys: trustedKeys(), allowMissing: true });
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
