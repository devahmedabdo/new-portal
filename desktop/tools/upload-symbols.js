#!/usr/bin/env node
// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn, spawnSync } = require('node:child_process');

/**
 * Puts a server release's symbols on the PLATFORM, so the portal's *Error
 * reports* show a laboratory's `main.jsc:1:620` as the file and line it is.
 *
 *   node tools/upload-symbols.js --symbols=<bundle>-symbols [--release=<version>] [--replace]
 *
 * A laboratory's own server ships its errors to the platform with the release
 * that made them (its SPACE_LAB_VERSION); the admin API decodes each stack with
 * `ERROR_SYMBOLS_DIR/<release>/` (default `~/error-symbols`). This tool puts the
 * folder there, over ssh as `release:publish` does (SERVER_USER@SERVER_HOST,
 * default aabdo@45.240.11.86): packed with tar into a hidden folder beside it,
 * its file count checked THERE, then renamed into place — the decoder never
 * sees half a release.
 *
 * The release is the bundle's own version, read from `manifest.json` in the
 * bundle beside the symbols (`server-1.1.0` beside `server-1.1.0-symbols`), or
 * given with `--release`. A release already there is refused unless
 * `--replace`: another build under the same version has other positions, and
 * its symbols would decode every stack of the first one WRONGLY, without a
 * sign. A rebuild takes a new version.
 *
 * The platform is where the symbols belong: the release machine and the
 * platform's own server, never a laboratory (they map the bytecode back to
 * the source). The folder is outside `~/desktop-releases`, which the API
 * serves files out of.
 */

const args = new Map(process.argv.slice(2).map((arg) => {
  const [flag, ...rest] = arg.replace(/^--/, '').split('=');
  return [flag, rest.join('=') || 'true'];
}));

/** @param {string} message @returns {never} */
const fail = (message) => {
  console.error(`\n  ✗ ${message}\n`);
  process.exit(1);
};

const REMOTE_DIR = 'error-symbols';
const SERVER = `${process.env.SERVER_USER || 'aabdo'}@${process.env.SERVER_HOST || '45.240.11.86'}`;
const SSH_OPTS = ['-o', 'BatchMode=yes', '-o', 'ConnectTimeout=20'];
/** The admin API's own rule (stack-decoder.ts): a release is a folder name and nothing more. */
const SAFE_RELEASE = /^[0-9A-Za-z][0-9A-Za-z.-]{0,39}$/;

/** @param {string} command */
function remote(command) {
  const run = spawnSync('ssh', [...SSH_OPTS, SERVER, command], { encoding: 'utf8' });
  if (run.status !== 0) fail(`On the server: ${command}\n    ${(run.stderr || run.error?.message || '').trim()}`);
  return run.stdout.trim();
}

/** Every `.jsc.map` under `dir`. @param {string} dir @returns {number} */
function countMaps(dir) {
  let count = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) count += countMaps(path.join(dir, entry.name));
    else if (entry.name.endsWith('.jsc.map')) count++;
  }
  return count;
}

/** The bundle's version, from the manifest beside the symbols. @param {string} symbols */
function releaseOf(symbols) {
  const bundle = symbols.replace(/-symbols$/i, '');
  if (bundle === symbols) return null;
  try {
    const version = JSON.parse(fs.readFileSync(path.join(bundle, 'manifest.json'), 'utf8')).version;
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}

/**
 * The folder packed by tar (run IN it: no drive letter for anything to read as a
 * host) into ssh, unpacked on the server.
 * @param {string} symbols @param {string} remoteDir
 */
function sendFolder(symbols, remoteDir) {
  return new Promise((resolve, reject) => {
    const tar = spawn('tar', ['-czf', '-', '.'], { cwd: symbols, stdio: ['ignore', 'pipe', 'inherit'] });
    const ssh = spawn('ssh', [...SSH_OPTS, SERVER, `tar -xzf - -C ${remoteDir}`], { stdio: ['pipe', 'inherit', 'inherit'] });
    tar.stdout.pipe(ssh.stdin);
    tar.on('error', reject);
    ssh.on('error', reject);
    let tarCode = /** @type {number | null} */ (null);
    tar.on('exit', (code) => (tarCode = code));
    ssh.on('exit', (code) => {
      if (code === 0 && tarCode === 0) resolve(undefined);
      else reject(new Error(`tar exited with ${tarCode}, ssh with ${code}`));
    });
  });
}

(async () => {
  const given = args.get('symbols');
  if (!given || given === 'true') fail('Name the release\'s symbols folder: --symbols=<bundle>-symbols');
  const symbols = path.resolve(given);
  if (!fs.existsSync(symbols) || !fs.statSync(symbols).isDirectory()) fail(`No folder at ${symbols}.`);
  const maps = countMaps(symbols);
  if (!maps) fail(`${symbols} holds no .jsc.map: it is not a release's symbols folder.`);

  const release = args.get('release') ?? releaseOf(symbols);
  if (!release) fail('Which release are these? Its bundle is not beside them — give --release=<the server version>.');
  if (!SAFE_RELEASE.test(release)) fail(`"${release}" is not a release name (letters, digits, dots and dashes).`);

  const target = `${REMOTE_DIR}/${release}`;
  const incoming = `${REMOTE_DIR}/.incoming-${release}`;
  console.log(`  symbols of ${release}: ${maps} maps → ${SERVER}:~/${target}`);

  const exists = remote(`test -e ${target} && echo yes || echo no`) === 'yes';
  if (exists && args.get('replace') !== 'true') {
    fail(`The platform already has symbols for ${release}. Another build under the same version decodes WRONGLY — build a new version, or --replace if these are the same build's.`);
  }

  remote(`rm -rf ${incoming} && mkdir -p ${incoming}`);
  await sendFolder(symbols, incoming).catch((error) => {
    remote(`rm -rf ${incoming}`);
    fail(`Sending failed: ${error.message}`);
  });
  const there = Number(remote(`find ${incoming} -name '*.jsc.map' -type f | wc -l`));
  if (there !== maps) {
    remote(`rm -rf ${incoming}`);
    fail(`The server has ${there} maps, this folder ${maps}: nothing was put in place.`);
  }
  remote(`rm -rf ${target}.old && { test -e ${target} && mv ${target} ${target}.old || true; } && mv ${incoming} ${target} && rm -rf ${target}.old`);
  console.log(`  ✓ ${maps} maps in ~/${target} — stacks from ${release} are decoded from now on.`);
})().catch((error) => fail(error.message));
