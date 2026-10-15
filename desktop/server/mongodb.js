// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const { MANIFEST } = require('./bundle');
const { loadServerConfig, paths } = require('./config');

/**
 * The MongoDB a server bundle carries — `mongodb\bin\mongod.exe`, its version
 * in the signed manifest — and the one rule that makes changing it safe:
 *
 *   a mongod opens data at its own featureCompatibilityVersion (FCV) or at
 *   the release before it: never older, never newer.
 *
 * So an update may move MongoDB ONE release ahead of the data's FCV, and the
 * data stays at that FCV — nothing here raises it by itself — which is what
 * lets the update roll back to the binary before. Raising it is a separate,
 * deliberate step, taken once the new version has proved itself:
 *
 *   node mongodb.js status    [--data-dir=…] [--out=<file>]
 *   node mongodb.js raise-fcv [--data-dir=…] [--out=<file>]    elevated, the service running
 *
 * After a raise the older binary can no longer open the data, and update.js
 * refuses to go back to it.
 */

const DEFAULT_DATA = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');

/** "8.0.4" → "8.0"; null when it is not a version. */
function series(/** @type {unknown} */ version) {
  const match = /^(\d+)\.(\d+)/.exec(String(version ?? ''));
  return match ? `${Number(match[1])}.${Number(match[2])}` : null;
}

/** Whether a mongod of `binary`'s release opens data at `fcv`: the same release, or the major one before it. */
function canOpen(/** @type {unknown} */ binary, /** @type {unknown} */ fcv) {
  const [b, f] = [series(binary), series(fcv)];
  if (!b || !f) return false;
  const [bMajor, bMinor] = b.split('.').map(Number);
  const [fMajor, fMinor] = f.split('.').map(Number);
  return (fMajor === bMajor && fMinor <= bMinor) || fMajor === bMajor - 1;
}

/** The mongod a bundle (or an installed version's folder) carries, or null. */
function bundledMongod(/** @type {string} */ dir) {
  const binary = path.join(dir, 'mongodb', 'bin', 'mongod.exe');
  return fs.existsSync(binary) ? binary : null;
}

/** The MongoDB version a bundle's signed manifest names, or null. */
function bundleMongoVersion(/** @type {string} */ dir) {
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), 'utf8'));
    return typeof manifest.mongodb === 'string' ? manifest.mongodb : null;
  } catch {
    return null;
  }
}

/**
 * What a mongod says it is: `{ version: '8.0.4', enterprise: false }`, or null
 * when it does not run here.
 */
function mongodBuild(/** @type {string} */ binary) {
  const result = spawnSync(binary, ['--version'], { encoding: 'utf8', windowsHide: true, timeout: 30_000 });
  const version = /db version v(\d+\.\d+\.\d+)/.exec(result.stdout ?? '')?.[1];
  if (result.status !== 0 || !version) return null;
  return { version, enterprise: /"modules"\s*:\s*\[[^\]]*"enterprise"/.test(result.stdout) };
}

/** The Visual C++ runtime installer a bundle carries beside its MongoDB, or null. */
function bundledRuntime(/** @type {string} */ dir) {
  const redist = path.join(dir, 'mongodb', 'vc_redist.x64.exe');
  return fs.existsSync(redist) ? redist : null;
}

/**
 * Makes sure a bundle's mongod starts on THIS PC before anything relies on it.
 * MongoDB's Windows builds import the Visual C++ 2015-2022 runtime
 * (MSVCP140, VCRUNTIME140), which Windows does not include: on a clean PC the
 * mongod a bundle carries would not start at all. When it does not, the
 * runtime installer the bundle carries (`mongodb\vc_redist.x64.exe`, from
 * MongoDB's own package) is run quietly — the caller is elevated — and the
 * mongod tried again. A PC that has the runtime runs nothing.
 *
 * @param {{ mongod: string, redist: string | null, log?: (line: string) => void,
 *           probe?: (binary: string) => ({ version: string } | null),
 *           install?: (redist: string) => number | null }} options
 */
function ensureMongodRuns({ mongod, redist, log = () => undefined, probe = mongodBuild, install = runRuntimeInstaller }) {
  const before = probe(mongod);
  if (before) return { version: before.version, runtimeInstalled: false };
  if (!redist) throw new Error(`MongoDB does not start on this PC (${mongod}), and the bundle carries no Visual C++ runtime installer to fix it.`);
  log('MongoDB needs the Visual C++ runtime: installing it');
  const code = install(redist);
  // 1638: a newer runtime is already installed; 3010: installed, a restart pending.
  if (code !== 0 && code !== 1638 && code !== 3010) throw new Error(`The Visual C++ runtime did not install (exit ${code}); MongoDB cannot start without it.`);
  const after = probe(mongod);
  if (!after) throw new Error(`MongoDB still does not start on this PC after the Visual C++ runtime was installed (exit ${code}): ${mongod}.`);
  log(`Visual C++ runtime installed (exit ${code}); MongoDB ${after.version} starts`);
  return { version: after.version, runtimeInstalled: true };
}

function runRuntimeInstaller(/** @type {string} */ redist) {
  return spawnSync(redist, ['/install', '/quiet', '/norestart'], { windowsHide: true, timeout: 600_000 }).status;
}

/** Whether a mongod.exe imports the Visual C++ runtime — read from its import table, without running it. */
function needsVcRuntime(/** @type {string} */ binary) {
  const image = fs.readFileSync(binary);
  return /VCRUNTIME140\.dll/i.test(image.toString('latin1'));
}

/** Whether this server runs the MongoDB of its installed version (`<root>\current\mongodb`) rather than one installed apart. */
function runsBundledMongo(/** @type {import('./config').ServerConfig} */ config) {
  if (typeof config.serverRoot !== 'string' || typeof config.mongod?.binary !== 'string') return false;
  // serverRoot is `<root>\current\api` on an installed server (install.js).
  const bundled = path.join(path.dirname(config.serverRoot), 'mongodb', 'bin', 'mongod.exe');
  return path.resolve(config.mongod.binary).toLowerCase() === path.resolve(bundled).toLowerCase();
}

/** The laboratory's MongoDB as root, through the API's own driver. */
async function withAdmin(/** @type {string} */ dataDir, /** @type {(admin: any) => Promise<any>} */ work) {
  const config = loadServerConfig(dataDir);
  const secrets = JSON.parse(fs.readFileSync(paths(dataDir).secretsFile, 'utf8'));
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const uri = `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${config.mongod.port}/admin?replicaSet=${config.mongod.replSet}&authSource=admin`;
  const client = await driver.MongoClient.connect(uri, { serverSelectionTimeoutMS: 8000 });
  try {
    return await work(client.db('admin'));
  } finally {
    await client.close();
  }
}

/** The data's featureCompatibilityVersion ("7.0"), from the running server. */
function readFcv(/** @type {string} */ dataDir) {
  return withAdmin(dataDir, async (admin) => {
    const reply = await admin.command({ getParameter: 1, featureCompatibilityVersion: 1 });
    return String(reply.featureCompatibilityVersion?.version ?? '');
  });
}

/**
 * Why `current` may not point at `targetDir`, or null when it may. Only a
 * server running its bundle's MongoDB is concerned: an update never changes
 * a MongoDB installed apart.
 *
 * `unreadable: 'allow'` is for a rollback by hand: it is wanted most when the
 * server is down, and a MongoDB given data it cannot open refuses to start
 * without touching it — applying the newer version again recovers.
 *
 * @param {{ dataDir: string, currentDir: string, targetDir: string, fcv?: () => Promise<string>, unreadable?: 'refuse' | 'allow' }} options
 */
async function mongoChangeProblem({ dataDir, currentDir, targetDir, fcv = () => readFcv(dataDir), unreadable = 'refuse' }) {
  const config = loadServerConfig(dataDir);
  if (!runsBundledMongo(config)) return null;
  const to = bundleMongoVersion(targetDir);
  if (!to || !bundledMongod(targetDir)) return 'This server runs the MongoDB its program carries, and this version carries none.';
  if (series(bundleMongoVersion(currentDir)) === series(to)) return null;
  let data;
  try {
    data = await fcv();
  } catch (error) {
    if (unreadable === 'allow') return null;
    return `This version changes MongoDB to ${series(to)}, and the data's compatibility version could not be read (${/** @type {Error} */ (error).message}): the server must be running.`;
  }
  if (canOpen(to, data)) return null;
  return Number(series(to)?.split('.')[0]) > Number(series(data)?.split('.')[0])
    ? `This version carries MongoDB ${series(to)}; the laboratory's data is at ${data}, more than one release behind. Install the version in between first, then raise the data to it (mongodb.js raise-fcv).`
    : `This version carries MongoDB ${series(to)}; the laboratory's data was raised to ${data}, which an older MongoDB cannot open.`;
}

/**
 * The data raised to the running binary's release — the step after an update
 * has proved itself. Refuses nothing it need not: a raise to where the data
 * already is changes nothing.
 */
async function raiseFcv(/** @type {string} */ dataDir) {
  const config = loadServerConfig(dataDir);
  const build = mongodBuild(config.mongod.binary);
  if (!build) throw new Error(`${config.mongod.binary} does not run.`);
  const target = /** @type {string} */ (series(build.version));
  const from = await readFcv(dataDir);
  if (from === target) return { fcv: from, changed: false };
  if (!canOpen(build.version, from)) throw new Error(`MongoDB ${build.version} cannot hold data at ${from}.`);
  // From 7.0 the command asks to be confirmed: it cannot be undone without a downgrade.
  const confirm = Number(target.split('.')[0]) >= 7 ? { confirm: true } : {};
  await withAdmin(dataDir, (admin) => admin.command({ setFeatureCompatibilityVersion: target, ...confirm }));
  return { fcv: await readFcv(dataDir), changed: true, from };
}

/** @param {string[]} argv */
async function mongodbCommand(argv) {
  const [command, ...rest] = argv;
  const dataDir = path.resolve(rest.find((arg) => arg.startsWith('--data-dir='))?.slice(11) || DEFAULT_DATA);
  const config = loadServerConfig(dataDir);
  switch (command) {
    case 'status': {
      const build = mongodBuild(config.mongod.binary);
      const fcv = await readFcv(dataDir).catch(() => null);
      return {
        binary: config.mongod.binary,
        bundled: runsBundledMongo(config),
        version: build?.version ?? null,
        fcv,
        canRaise: !!(build && fcv && series(build.version) !== fcv),
      };
    }
    case 'raise-fcv':
      return raiseFcv(dataDir);
    default:
      throw new Error('Usage: node mongodb.js status | raise-fcv [--data-dir=…]');
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const out = argv.find((arg) => arg.startsWith('--out='))?.slice(6);
  const write = (/** @type {object} */ result) => {
    const text = JSON.stringify(result);
    console.log(text);
    if (out) fs.writeFileSync(out, text);
  };
  mongodbCommand(argv).then(write, (error) => {
    write({ error: /** @type {Error} */ (error).message });
    process.exitCode = 1;
  });
}

module.exports = {
  series,
  canOpen,
  bundledMongod,
  bundledRuntime,
  bundleMongoVersion,
  mongodBuild,
  ensureMongodRuns,
  needsVcRuntime,
  runsBundledMongo,
  readFcv,
  mongoChangeProblem,
  raiseFcv,
  mongodbCommand,
};
