// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { copyTree, writeManifest, verifyBundle } = require('../server/bundle');
const { ASSEMBLES } = require('../server/versions');
const { compileBundle } = require('./bytecode');
const { assertShippableLabBuild } = require('./lab-build');
const { mongodBuild, needsVcRuntime } = require('../server/mongodb');

/**
 * Builds a server bundle (server/bundle.js) — one version of the laboratory
 * server, ready for offline media or an update:
 *
 *   node tools/build-server-bundle.js --version=1.0.0 --out=<new folder>
 *        [--backend=D:\Back-End\space-sass]      built first: npx nest build lab && npx nest build whatsapp
 *        [--lab=../dist/lab/browser]             built first: ng build lab
 *        [--node=<node.exe>]                     the runtime to ship (default: this one)
 *        [--modules=<prepared node_modules>]     else `npm ci --omit=dev` from the backend's lock file
 *        [--sign-key=<private.pem> --kid=<id>]   the release key (tools/update-keygen.js)
 *        [--mongodb=<MongoDB Server folder>]     the MongoDB to ship, e.g. C:\Program Files\MongoDB\Server\8.0
 *        [--allow-enterprise]                    an unsigned developer bundle only (see below)
 *        [--symbols=<new folder>]                the source maps (default: <out>-symbols, beside it)
 *        [--plain]                               no bytecode: an unsigned developer bundle only
 *
 * Unsigned without --sign-key: such a bundle installs only where a developer
 * has deliberately allowed unsigned ones.
 *
 * The server's own code ships as V8 bytecode with an integrity seal
 * (tools/bytecode.js, server/integrity.js, ARCHITECTURE.md D26), and its
 * source maps go to the symbols folder, which is kept with the release and
 * never shipped: tools/decode-stack.js reads a laboratory's stack traces with
 * it. Lose it and those traces say which function, not which line.
 *
 * --mongodb copies its mongod.exe (and any DLL beside it) into mongodb\bin,
 * its licence files into mongodb\, and names the version in the signed
 * manifest — install.js then uses it and update.js decides when a new one may
 * replace it (server/mongodb.js). It must be MongoDB Community Server: an
 * Enterprise build is licensed per customer and is never redistributed, so it
 * is refused, unless --allow-enterprise for an UNSIGNED bundle a developer
 * tests with on their own PC.
 *
 * MongoDB's Windows builds import the Visual C++ runtime, which Windows does
 * not include. Its installer, `vc_redist.x64.exe`, travels in MongoDB's zip
 * package beside mongod.exe; it goes into mongodb\, and the server runs it
 * only on a PC where the mongod does not start without it
 * (server/mongodb.js ensureMongodRuns). A signed bundle is refused without it —
 * use the zip package, not a folder an MSI installed.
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

/**
 * The MongoDB to ship, checked before anything is built: where its mongod is,
 * that it runs, and that it may be redistributed at all.
 *
 * @param {string} source a MongoDB Server folder, or its bin folder
 * @param {{ allowEnterprise: boolean, signed: boolean }} options
 */
function checkMongoSource(source, { allowEnterprise, signed }) {
  const bin = [path.join(source, 'bin'), source].find((dir) => fs.existsSync(path.join(dir, 'mongod.exe')));
  if (!bin) throw new Error(`No mongod.exe in ${source} or its bin folder.`);
  const build = mongodBuild(path.join(bin, 'mongod.exe'));
  if (!build) throw new Error(`${path.join(bin, 'mongod.exe')} does not run here.`);
  if (build.enterprise && !allowEnterprise) {
    throw new Error(`${source} is MongoDB Enterprise ${build.version}: it is never redistributed. Ship MongoDB Community Server (--allow-enterprise only for an unsigned bundle on a developer's own PC).`);
  }
  const home = path.basename(bin).toLowerCase() === 'bin' ? path.dirname(bin) : bin;
  const redist = [bin, home].map((dir) => path.join(dir, 'vc_redist.x64.exe')).find((file) => fs.existsSync(file)) ?? null;
  if (!redist && needsVcRuntime(path.join(bin, 'mongod.exe'))) {
    const why = `${path.join(bin, 'mongod.exe')} needs the Visual C++ runtime, and no vc_redist.x64.exe is beside it: a PC without the runtime could not start it. Use MongoDB's zip package, which carries it.`;
    if (signed) throw new Error(why);
    console.warn(`WARNING: ${why} (unsigned bundle: built anyway)`);
  }
  return { bin, home, build, redist };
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
  // The WhatsApp gateway (server/whatsapp.js, D28): every bundle carries it; the licence decides whether it runs.
  const whatsappEntry = path.join(backend, 'dist', 'apps', 'whatsapp', 'apps', 'whatsapp', 'src', 'main.js');
  if (!fs.existsSync(whatsappEntry)) throw new Error(`No WhatsApp gateway build at ${whatsappEntry}: run "npx nest build whatsapp" in ${backend}.`);
  // A production build only: a development one ships screens that fail (tools/lab-build.js).
  assertShippableLabBuild(lab);
  const signKey = values.get('sign-key');
  const plain = values.has('plain');
  if (plain && signKey) throw new Error('--plain is for an unsigned developer bundle: a signed one is a release, and ships as bytecode.');
  const symbols = path.resolve(values.get('symbols') ?? `${out}-symbols`);
  if (!plain && fs.existsSync(symbols)) throw new Error(`${symbols} exists: symbols are written into a new folder.`);
  const mongoSource = values.has('mongodb') ? checkMongoSource(path.resolve(need('mongodb')), { allowEnterprise: values.has('allow-enterprise') && !values.has('sign-key'), signed: values.has('sign-key') }) : null;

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
  await copyDir(path.join(backend, 'dist', 'apps', 'whatsapp'), path.join(api, 'dist', 'apps', 'whatsapp'), (name) => !name.endsWith('.tsbuildinfo'));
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

  /** @type {string | null} */
  let mongodb = null;
  if (mongoSource) {
    step('mongodb');
    const { bin, home } = mongoSource;
    const target = path.join(out, 'mongodb');
    await fs.promises.mkdir(path.join(target, 'bin'), { recursive: true });
    for (const name of fs.readdirSync(bin)) {
      if (name.toLowerCase() === 'mongod.exe' || /\.dll$/i.test(name)) await fs.promises.copyFile(path.join(bin, name), path.join(target, 'bin', name));
    }
    for (const name of fs.readdirSync(home)) {
      if (/^(LICENSE|MPL|README|THIRD-PARTY)/i.test(name) && fs.statSync(path.join(home, name)).isFile()) await fs.promises.copyFile(path.join(home, name), path.join(target, name));
    }
    if (mongoSource.redist) await fs.promises.copyFile(mongoSource.redist, path.join(target, 'vc_redist.x64.exe'));
    // The copy itself must run here. (The Visual C++ runtime it imports is on this PC either way:
    // that one is checked on the laboratory's PC, by ensureMongodRuns.)
    const build = mongodBuild(path.join(target, 'bin', 'mongod.exe'));
    if (!build || build.version !== mongoSource.build.version) throw new Error(`The copied mongod.exe does not run (${home}).`);
    mongodb = build.version;
    step(`mongodb ${mongodb}${build.enterprise ? ' (Enterprise — unsigned, never to ship)' : ''}`);
  }

  step('server');
  await copyDir(path.join(DESKTOP, 'server'), path.join(out, 'server'), (name) => !name.includes('node_modules'));
  await fs.promises.mkdir(path.join(out, 'src', 'shared'), { recursive: true });
  await copyDir(path.join(DESKTOP, 'src', 'shared'), path.join(out, 'src', 'shared'));

  /** @type {{ files: number, ms: number } | null} */
  let compiled = null;
  if (!plain) {
    step('bytecode');
    const seal = signKey ? { signed: /** @type {const} */ (true), kid: need('kid'), key: publicOf(await fs.promises.readFile(path.resolve(signKey), 'utf8')) } : { signed: /** @type {const} */ (false) };
    compiled = await compileBundle(out, { symbols, seal, log: step });
    step(`bytecode: ${compiled.files} files in ${(compiled.ms / 1000).toFixed(1)} s; source maps in ${symbols}`);
  }

  step('manifest');
  const manifest = await writeManifest(out, {
    version,
    kid: signKey ? need('kid') : undefined,
    privateKeyPem: signKey ? await fs.promises.readFile(path.resolve(signKey), 'utf8') : undefined,
    extra: {
      node: spawnSync(path.join(out, 'node', 'node.exe'), ['-v'], { encoding: 'utf8' }).stdout.trim(),
      ...(mongodb ? { mongodb } : {}),
      // Signed with the rest: this version's updater can take a LIGHT bundle (server/versions.js).
      assembles: ASSEMBLES,
    },
  });
  const checked = await verifyBundle(out, { allowUnsigned: !signKey, keys: signKey ? { [need('kid')]: publicOf(await fs.promises.readFile(path.resolve(signKey), 'utf8')) } : {} });
  if (!checked.ok) throw new Error(`The bundle does not verify: ${checked.reason}`);
  console.log(JSON.stringify({ out, version, files: Object.keys(manifest.files).length, signed: !!signKey, bytecode: compiled ? compiled.files : 0, symbols: compiled ? symbols : null, node: manifest.node, mongodb: manifest.mongodb ?? null }));
}

function publicOf(/** @type {string} */ pem) {
  const crypto = require('node:crypto');
  return crypto.createPublicKey(pem).export({ type: 'spki', format: 'der' }).toString('base64');
}

main().catch((error) => {
  console.error(`build-server-bundle: ${error.message}`);
  process.exit(1);
});
