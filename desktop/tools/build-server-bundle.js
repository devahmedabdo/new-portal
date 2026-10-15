// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { copyTree, writeManifest, verifyBundle } = require('../server/bundle');

/**
 * Builds a server bundle (server/bundle.js) — one version of the laboratory
 * server, ready for offline media or an update:
 *
 *   node tools/build-server-bundle.js --version=1.0.0 --out=<new folder>
 *        [--backend=D:\Back-End\space-sass]      built first: npx nest build lab
 *        [--lab=../dist/lab/browser]             built first: ng build lab
 *        [--node=<node.exe>]                     the runtime to ship (default: this one)
 *        [--modules=<prepared node_modules>]     else `npm ci --omit=dev` from the backend's lock file
 *        [--sign-key=<private.pem> --kid=<id>]   the release key (tools/update-keygen.js)
 *
 * Unsigned without --sign-key: such a bundle installs only where a developer
 * has deliberately allowed unsigned ones. MongoDB is not bundled (Q2).
 *
 * The production modules hold native code (bcrypt) built for ONE Node ABI:
 * the bundle refuses itself if they do not load with the Node it ships.
 */

const DESKTOP = path.join(__dirname, '..');

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

async function copyDir(/** @type {string} */ from, /** @type {string} */ to, /** @type {(name: string) => boolean} */ keep = () => true) {
  await fs.promises.cp(from, to, { recursive: true, filter: (source) => keep(path.relative(from, source)), verbatimSymlinks: false, dereference: true });
}

async function main() {
  const values = flags(process.argv.slice(2));
  const need = (/** @type {string} */ name) => {
    const value = values.get(name);
    if (!value || value === 'true') throw new Error(`Missing --${name}=…`);
    return value;
  };
  const version = need('version');
  const out = path.resolve(need('out'));
  const backend = path.resolve(values.get('backend') ?? path.join(DESKTOP, '..', '..', '..', 'Back-End', 'space-sass'));
  const lab = path.resolve(values.get('lab') ?? path.join(DESKTOP, '..', 'dist', 'lab', 'browser'));
  const node = path.resolve(values.get('node') ?? process.execPath);
  if (fs.existsSync(out)) throw new Error(`${out} exists: a bundle is built into a new folder.`);
  const labEntry = path.join(backend, 'dist', 'apps', 'lab', 'apps', 'lab', 'src', 'main.js');
  if (!fs.existsSync(labEntry)) throw new Error(`No lab API build at ${labEntry}: run "npx nest build lab" in ${backend}.`);
  if (!fs.existsSync(path.join(lab, 'index.html'))) throw new Error(`No lab app build at ${lab}: run "ng build lab".`);

  const step = (/** @type {string} */ text) => console.log(`· ${text}`);
  await fs.promises.mkdir(out, { recursive: true });

  step('node');
  await fs.promises.mkdir(path.join(out, 'node'));
  await fs.promises.copyFile(node, path.join(out, 'node', 'node.exe'));
  const license = path.join(path.dirname(node), 'LICENSE');
  if (fs.existsSync(license)) await fs.promises.copyFile(license, path.join(out, 'node', 'LICENSE'));

  step('api');
  const api = path.join(out, 'api');
  await fs.promises.mkdir(api);
  for (const file of ['package.json', 'package-lock.json']) await fs.promises.copyFile(path.join(backend, file), path.join(api, file));
  await copyDir(path.join(backend, 'dist', 'apps', 'lab'), path.join(api, 'dist', 'apps', 'lab'), (name) => !name.endsWith('.tsbuildinfo'));
  // The API reads its messages from the source tree at run time (libs/i18n/src/i18n.module.ts:
  // `<cwd>/libs/i18n/src/translation`), as the cloud's image does: they travel beside dist\.
  await copyDir(path.join(backend, 'libs', 'i18n', 'src', 'translation'), path.join(api, 'libs', 'i18n', 'src', 'translation'));
  const modules = values.get('modules');
  if (modules) {
    step(`modules: copying ${modules}`);
    await copyTree(path.resolve(modules), path.join(api, 'node_modules'));
  } else {
    step('modules: npm ci --omit=dev');
    const npm = spawnSync(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['ci', '--omit=dev', '--no-audit', '--no-fund', '--prefer-offline'], { cwd: api, stdio: 'inherit', shell: true });
    if (npm.status !== 0) throw new Error('npm ci failed.');
  }
  const loads = spawnSync(path.join(out, 'node', 'node.exe'), ['-e', "require('bcrypt'); require('mongodb'); process.stdout.write('ok')"], { cwd: api, encoding: 'utf8' });
  if (loads.stdout !== 'ok') throw new Error(`The production modules do not load with the Node this bundle ships: ${(loads.stderr || '').trim().split('\n').pop()}`);

  step('lab');
  await copyDir(lab, path.join(out, 'lab'), (name) => !name.endsWith('.map'));
  // The screens' own version, beside index.html: the lab app compares it with the
  // x-space-version its API sends (the same version, from the same bundle).
  await fs.promises.writeFile(path.join(out, 'lab', 'space-lab-version.json'), `${JSON.stringify({ version })}\n`);

  step('server');
  await copyDir(path.join(DESKTOP, 'server'), path.join(out, 'server'), (name) => !name.includes('node_modules'));
  await fs.promises.mkdir(path.join(out, 'src', 'shared'), { recursive: true });
  await copyDir(path.join(DESKTOP, 'src', 'shared'), path.join(out, 'src', 'shared'));

  step('manifest');
  const signKey = values.get('sign-key');
  const manifest = await writeManifest(out, {
    version,
    kid: signKey ? need('kid') : undefined,
    privateKeyPem: signKey ? await fs.promises.readFile(path.resolve(signKey), 'utf8') : undefined,
    extra: { node: spawnSync(path.join(out, 'node', 'node.exe'), ['-v'], { encoding: 'utf8' }).stdout.trim() },
  });
  const checked = await verifyBundle(out, { allowUnsigned: !signKey, keys: signKey ? { [need('kid')]: publicOf(await fs.promises.readFile(path.resolve(signKey), 'utf8')) } : {} });
  if (!checked.ok) throw new Error(`The bundle does not verify: ${checked.reason}`);
  console.log(JSON.stringify({ out, version, files: Object.keys(manifest.files).length, signed: !!signKey, node: manifest.node }));
}

function publicOf(/** @type {string} */ pem) {
  const crypto = require('node:crypto');
  return crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' }).toString('base64');
}

main().catch((error) => {
  console.error(`build-server-bundle: ${error.message}`);
  process.exit(1);
});
