#!/usr/bin/env node
// @ts-check
'use strict';
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

/**
 * Builds a whole desktop release — the libraries, the lab API, the lab app, the
 * signed server bundle and the installer that carries it — in ONE command, each
 * step's output written to a log file and only a line per step printed:
 *
 *   npm run release:build -- --server=1.1.20 --app=1.0.23
 *   npm run release:build -- --dry-run                       the plan and the checks; nothing built
 *   npm run release:build -- --from=installer --server=1.1.20 --app=1.0.23   resume after a failure
 *
 *   --server=x.y.z    default: the patch after the newest server-x.y.z under the release root
 *   --app=x.y.z       default: the patch after desktop/package.json's version
 *   --from=<step>     libs | backend | lab | server | media | installer | verify
 *   --root=<folder>   default C:\SpaceLab-release (the day's folder goes inside it)
 *   --date=yyyy-mm-dd default today
 *   --key=<pem> --kid=<id>          default D:\SpaceLab-keys\space-lab-update-2026-1.pem, 2026-1
 *   --mongodb=<folder> --winsw=<exe> default under <root>\tools
 *   --min-free-gb=6   Windows commit memory free before each heavy step
 *
 * It PUBLISHES NOTHING: the summary ends with the publish and symbols commands,
 * which stay a person's decision.
 *
 * What it guards, because each went wrong once (desktop/docs/OPERATIONS.md):
 * - a DEVELOPMENT lab build (server 1.1.15 / app 1.0.18 shipped one) — the lab
 *   step builds production and the verify step reads both copies inside the
 *   installer;
 * - Windows running out of commit memory mid-build (`Zone Allocation failed`,
 *   `Array buffer allocation failed`) while `ng serve` ran beside it — checked
 *   before the bundle and the installer, with the `ng serve` processes named;
 * - a server file the app requires missing from `build.files` (1.0.10 could not
 *   start) — test/packaging.test.js runs first;
 * - a version used twice — refused if any day's folder already holds it.
 */

const DESKTOP = path.join(__dirname, '..');
const WORKSPACE = path.join(DESKTOP, '..');
const LIBS = path.join(WORKSPACE, '..', 'space-libs');
const BACKEND = path.join(WORKSPACE, '..', '..', 'Back-End', 'space-sass');

const STEPS = /** @type {const} */ (['libs', 'backend', 'lab', 'server', 'media', 'installer', 'verify']);
/** @typedef {typeof STEPS[number]} Step */

// ----- pure helpers (test/release-build.test.js) ------------------------------------------

/** @param {string} text */
function parseVersion(text) {
  const match = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(text ?? '').trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
}

/** @param {string} a @param {string} b */
function compareVersions(a, b) {
  const x = parseVersion(a);
  const y = parseVersion(b);
  if (!x || !y) throw new Error(`Not a version: ${!x ? a : b}`);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}

/** @param {string} version */
function nextPatch(version) {
  const v = parseVersion(version);
  if (!v) throw new Error(`Not a version: ${version}`);
  return `${v[0]}.${v[1]}.${v[2] + 1}`;
}

/**
 * Every FULL server bundle and installer already built under the release root,
 * by version — `server-1.1.19`, `installer-1.0.22`; light copies
 * (`server-1.1.12-light`) are not releases of their own, and neither is a
 * folder a failed run left: a bundle counts once its manifest is written (its
 * last step), an installer once its .exe is there.
 *
 * @param {string} root
 * @returns {{ servers: Map<string, string>, installers: Map<string, string> }} version → folder
 */
function builtReleases(root) {
  const servers = new Map();
  const installers = new Map();
  let days = [];
  try {
    days = fs.readdirSync(root, { withFileTypes: true }).filter((entry) => entry.isDirectory());
  } catch {
    return { servers, installers };
  }
  for (const day of days) {
    let inner = [];
    try {
      inner = fs.readdirSync(path.join(root, day.name), { withFileTypes: true }).filter((entry) => entry.isDirectory());
    } catch {
      continue;
    }
    for (const entry of inner) {
      const folder = path.join(root, day.name, entry.name);
      const server = /^server-(\d+\.\d+\.\d+)$/.exec(entry.name);
      if (server && fs.existsSync(path.join(folder, 'manifest.json'))) servers.set(server[1], folder);
      const installer = /^installer-(\d+\.\d+\.\d+)$/.exec(entry.name);
      if (installer && fs.existsSync(path.join(folder, `Space Lab Setup ${installer[1]}.exe`))) installers.set(installer[1], folder);
    }
  }
  return { servers, installers };
}

/** @param {Iterable<string>} versions */
function newest(versions) {
  let best = null;
  for (const version of versions) if (!best || compareVersions(version, best) > 0) best = version;
  return best;
}

/** A process running `ng serve` — the reason a build ran out of memory twice. @param {string} commandLine */
function isNgServe(commandLine) {
  return /(@angular[\\/]cli[\\/]bin[\\/]ng(\.js)?|\bng(\.js|\.cmd)?)"?\s+serve\b/i.test(commandLine ?? '');
}

/**
 * A test run — Jest and its workers, Vitest, `ng test`: on 2026-12-09 three Jest workers held
 * 3.7 GB beside a release, and its installer step was refused for memory.
 *
 * @param {string} commandLine
 */
function isTestRun(commandLine) {
  return /jest-worker[\\/]|[\\/]jest[\\/]bin[\\/]jest(\.js)?\b|\bvitest\b|(@angular[\\/]cli[\\/]bin[\\/]ng(\.js)?|\bng(\.js|\.cmd)?)"?\s+test\b/i.test(commandLine ?? '');
}

/** The libraries' `npm run watch`: it keeps their dist current, and a build beside it would fight it. @param {string} commandLine */
function isLibsWatch(commandLine) {
  return /tools[\\/]build\.mjs"?\s+--watch\b/i.test(commandLine ?? '');
}

/** @param {string[]} argv */
function readFlags(argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    if (!arg.startsWith('--')) throw new Error(`Unexpected argument: ${arg}`);
    const [flag, ...rest] = arg.slice(2).split('=');
    values.set(flag, rest.join('=') || 'true');
  }
  return values;
}

/** @param {Date} date */
function localDay(date) {
  const pad = (/** @type {number} */ n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** @param {number} ms */
function duration(ms) {
  const seconds = Math.round(ms / 1000);
  const minutes = Math.floor(seconds / 60);
  return minutes ? `${minutes}m ${String(seconds % 60).padStart(2, '0')}s` : `${seconds}s`;
}

/**
 * The release to build, from the flags and what is already on disk — every
 * refusal decided here, before anything runs.
 *
 * @param {Map<string, string>} flags
 * @param {{ packageVersion: string, today: string, built?: ReturnType<typeof builtReleases> }} context
 */
function planRelease(flags, { packageVersion, today, built }) {
  const known = ['server', 'app', 'from', 'root', 'date', 'key', 'kid', 'mongodb', 'winsw', 'min-free-gb', 'dry-run'];
  for (const flag of flags.keys()) if (!known.includes(flag)) throw new Error(`Unknown option --${flag}`);

  const from = /** @type {Step} */ (flags.get('from') ?? 'libs');
  if (!STEPS.includes(from)) throw new Error(`--from must be one of ${STEPS.join(', ')}`);
  const resuming = flags.has('from');
  if (resuming && (!flags.has('server') || !flags.has('app'))) {
    throw new Error('--from resumes a release: name its --server and --app as well.');
  }

  const root = path.resolve(flags.get('root') ?? 'C:\\SpaceLab-release');
  const date = flags.get('date') ?? today;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new Error(`--date must be yyyy-mm-dd, not ${date}`);
  const releases = built ?? builtReleases(root);

  const newestServer = newest(releases.servers.keys());
  const server = flags.get('server') ?? (newestServer ? nextPatch(newestServer) : null);
  if (!server) throw new Error(`No server-x.y.z under ${root} to count from: name --server.`);
  const app = flags.get('app') ?? nextPatch(packageVersion);
  for (const [name, value] of [['server', server], ['app', app]]) {
    if (!parseVersion(value)) throw new Error(`--${name} must be x.y.z, not ${value}`);
  }

  const day = path.join(root, date);
  const serverDir = path.join(day, `server-${server}`);
  const installerDir = path.join(day, `installer-${app}`);
  const at = (/** @type {Step} */ step) => STEPS.indexOf(step);

  // A version is built once: every PC is offered only a NEWER one, and a second
  // build under the same number would also decode error reports wrongly.
  const serverElsewhere = releases.servers.get(server);
  if (at(from) <= at('server')) {
    if (serverElsewhere) throw new Error(`Server ${server} is already built (${serverElsewhere}): take a new version.`);
    if (newestServer && compareVersions(server, newestServer) <= 0) {
      throw new Error(`Server ${server} is not newer than ${newestServer}, the newest already built.`);
    }
  } else if (!serverElsewhere || path.resolve(serverElsewhere) !== path.resolve(serverDir)) {
    throw new Error(`Resuming at ${from} needs the server bundle ${serverDir}, built by the earlier run.`);
  }

  const installerElsewhere = releases.installers.get(app);
  if (installerElsewhere && path.resolve(installerElsewhere) !== path.resolve(installerDir)) {
    throw new Error(`Installer ${app} is already built (${installerElsewhere}): take a new version.`);
  }
  if (compareVersions(app, packageVersion) < 0) {
    throw new Error(`App ${app} is older than desktop/package.json's ${packageVersion}.`);
  }

  const tools = path.join(root, 'tools');
  return {
    from,
    resuming,
    dryRun: flags.has('dry-run'),
    root,
    day,
    server,
    app,
    serverDir,
    symbolsDir: `${serverDir}-symbols`,
    installerDir,
    installerExe: path.join(installerDir, `Space Lab Setup ${app}.exe`),
    logs: path.join(day, `logs-${app}`),
    key: path.resolve(flags.get('key') ?? 'D:\\SpaceLab-keys\\space-lab-update-2026-1.pem'),
    kid: flags.get('kid') ?? '2026-1',
    mongodb: path.resolve(flags.get('mongodb') ?? path.join(tools, 'mongodb-8.0.34', 'mongodb-win32-x86_64-windows-8.0.34')),
    winsw: path.resolve(flags.get('winsw') ?? path.join(tools, 'winsw-2.12.0', 'WinSW-x64.exe')),
    minFreeGb: Number(flags.get('min-free-gb') ?? 6),
    runs: (/** @type {Step} */ step) => at(step) >= at(from),
  };
}

// ----- the machine ------------------------------------------------------------------------

/**
 * Free commit memory and the node processes, in one PowerShell call (encoded,
 * so no quoting reaches the command line).
 *
 * @returns {{ freeGb: number | null, processes: { pid: number, commandLine: string }[] }}
 */
function machine() {
  if (process.platform !== 'win32') return { freeGb: null, processes: [] };
  const script = [
    '$os = Get-CimInstance Win32_OperatingSystem',
    "$p = @(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Select-Object ProcessId,CommandLine)",
    '@{ freeKb = $os.FreeVirtualMemory; procs = $p } | ConvertTo-Json -Compress -Depth 3',
  ].join('; ');
  const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-EncodedCommand', Buffer.from(script, 'utf16le').toString('base64')], { encoding: 'utf8', timeout: 60_000 });
  try {
    const data = JSON.parse(result.stdout);
    const processes = /** @type {any[]} */ ([]).concat(data.procs ?? []).map((p) => ({ pid: Number(p.ProcessId), commandLine: String(p.CommandLine ?? '') }));
    return { freeGb: Number(data.freeKb) / 1024 / 1024, processes: processes.filter((p) => p.pid !== process.pid) };
  } catch {
    return { freeGb: null, processes: [] };
  }
}

/** @param {string} where */
function freeDiskGb(where) {
  try {
    const stats = fs.statfsSync(where);
    return (stats.bavail * stats.bsize) / 1024 ** 3;
  } catch {
    return null;
  }
}

/** @param {string} repo */
function gitState(repo) {
  const head = spawnSync('git', ['-C', repo, 'rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).stdout.trim();
  const changed = spawnSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean).length;
  return head ? `${head}${changed ? ` + ${changed} uncommitted` : ''}` : 'not a git repository';
}

// ----- running ----------------------------------------------------------------------------

/** @param {string} message */
function say(message) {
  process.stdout.write(`${message}\n`);
  const line = `[${new Date().toTimeString().slice(0, 8)}] ${message}\n`;
  if (transcript.file) fs.appendFileSync(transcript.file, line);
  else transcript.pending.push(line);
}

/**
 * Every line printed also goes to `<logs>/release.log` once a run starts — a
 * resumed run appends to it — so what a console showed, a refusal included,
 * can be read afterwards without anyone copying it.
 */
const transcript = { file: /** @type {string | null} */ (null), pending: /** @type {string[]} */ ([]) };

/** @param {string} file */
function keepTranscript(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  transcript.file = file;
  fs.appendFileSync(file, `\n${transcript.pending.join('')}`);
  transcript.pending = [];
}

/** A log file of its own; an earlier one under the same name is kept aside, never overwritten. @param {string} file */
function openLog(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.existsSync(file)) {
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
    fs.renameSync(file, file.replace(/\.log$/, `.${stamp}.log`));
  }
  return fs.openSync(file, 'a');
}

/** @param {string} file @param {number} count */
function lastLines(file, count) {
  try {
    return fs.readFileSync(file, 'utf8').split(/\r?\n/).filter((line) => line.trim()).slice(-count).join('\n');
  } catch {
    return '';
  }
}

/**
 * @param {ReturnType<typeof planRelease>} plan
 * @param {Step} step
 * @param {string} log
 * @param {string} reason
 */
function fail(plan, step, log, reason) {
  say(`✗ ${step} — ${reason}`);
  if (log) {
    say(`  log: ${log}`);
    const tail = lastLines(log, 25);
    if (tail) say(tail.split('\n').map((line) => `  │ ${line}`).join('\n'));
    if (/allocation failed|heap out of memory|Zone Allocation|ENOMEM|VirtualAlloc/i.test(lastLines(log, 200))) {
      say('  Windows ran out of memory: close `ng serve` (and other heavy programs), then resume.');
    }
  }
  say(`  resume: ${resumeCommand(plan, step)}`);
  process.exit(1);
}

/**
 * The command that resumes at `step` — with the day's folder when it is no longer today:
 * a release started before midnight and resumed after it looked for its bundle in the new day.
 *
 * @param {ReturnType<typeof planRelease>} plan
 * @param {Step} step
 */
function resumeCommand(plan, step) {
  const day = plan.day.endsWith(localDay(new Date())) ? '' : ` --date=${path.basename(plan.day)}`;
  return `npm run release:build -- --from=${step} --server=${plan.server} --app=${plan.app}${day}`;
}

/**
 * The heavy programs beside the release, named so they can be closed.
 *
 * @param {{ pid: number, commandLine: string }[]} processes
 */
function heavyNeighbours(processes) {
  return [
    ...processes.filter((p) => isNgServe(p.commandLine)).map((p) => ({ ...p, what: 'ng serve' })),
    ...processes.filter((p) => isTestRun(p.commandLine)).map((p) => ({ ...p, what: 'a test run' })),
  ];
}

/**
 * Runs commands one after another into one log; the first that fails stops the release.
 *
 * @param {ReturnType<typeof planRelease>} plan
 * @param {Step} step
 * @param {string} logName
 * @param {{ cmd: string, args: string[], cwd: string, env?: NodeJS.ProcessEnv, shell?: boolean }[]} commands
 */
function runStep(plan, step, logName, commands) {
  const log = path.join(plan.logs, logName);
  const fd = openLog(log);
  try {
    for (const command of commands) {
      fs.writeSync(fd, `\n$ ${path.basename(command.cmd)} ${command.args.join(' ')}   (in ${command.cwd})\n`);
      const result = spawnSync(command.cmd, command.args, { cwd: command.cwd, env: command.env ?? process.env, stdio: ['ignore', fd, fd], shell: command.shell ?? false, windowsHide: true });
      if (result.error) fail(plan, step, log, result.error.message);
      if (result.status !== 0) fail(plan, step, log, `exit code ${result.status}`);
    }
  } finally {
    fs.closeSync(fd);
  }
  return log;
}

/** @param {ReturnType<typeof planRelease>} plan @param {Step} step */
function enoughMemory(plan, step) {
  const { freeGb, processes } = machine();
  if (freeGb === null || freeGb >= plan.minFreeGb) return;
  say(`✗ ${step} — only ${freeGb.toFixed(1)} GB of commit memory free (${plan.minFreeGb} GB needed): builds died of this before.`);
  for (const p of heavyNeighbours(processes)) say(`  ${p.what} is running: PID ${p.pid}  ${p.commandLine.slice(0, 120)}`);
  say(`  close it (or lower --min-free-gb), then: ${resumeCommand(plan, step)}`);
  process.exit(1);
}

async function main() {
  // Below normal, so the PC stays usable while it builds (4 cores, every one busy for minutes);
  // on Windows every program it starts — ng, esbuild, electron-builder, 7-Zip — inherits it.
  try {
    os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    /* not allowed here: build at normal priority */
  }
  const started = Date.now();
  const packageVersion = JSON.parse(fs.readFileSync(path.join(DESKTOP, 'package.json'), 'utf8')).version;
  const plan = planRelease(readFlags(process.argv.slice(2)), { packageVersion, today: localDay(new Date()) });

  // ----- before anything runs ----------------------------------------------------------
  const problems = [];
  const notes = [];
  if (plan.runs('server')) {
    if (!fs.existsSync(plan.key)) problems.push(`No release key at ${plan.key} (plug in its media, or --key=).`);
    if (!fs.existsSync(plan.mongodb)) problems.push(`No MongoDB at ${plan.mongodb} (--mongodb=).`);
    if (fs.existsSync(plan.serverDir)) problems.push(`${plan.serverDir} exists from an earlier run: delete it and its -symbols, then run again.`);
    if (fs.existsSync(plan.symbolsDir)) problems.push(`${plan.symbolsDir} exists from an earlier run: delete it, then run again.`);
  }
  if (plan.runs('media') && !fs.existsSync(plan.winsw)) problems.push(`No WinSW at ${plan.winsw} (--winsw=).`);
  if (plan.runs('installer') && fs.existsSync(plan.installerExe)) problems.push(`${plan.installerExe} is already built.`);
  if (plan.runs('libs') && !fs.existsSync(LIBS)) problems.push(`No libraries workspace at ${LIBS}.`);
  if (plan.runs('backend') && !fs.existsSync(BACKEND)) problems.push(`No backend at ${BACKEND}.`);

  const { freeGb, processes } = machine();
  const watching = processes.some((p) => isLibsWatch(p.commandLine));
  for (const what of ['ng serve', 'a test run']) {
    const pids = heavyNeighbours(processes).filter((p) => p.what === what).map((p) => p.pid);
    if (pids.length) notes.push(`${what} is running (PID ${pids.join(', ')}): close it if memory runs short.`);
  }
  if (freeGb !== null) notes.push(`commit memory free: ${freeGb.toFixed(1)} GB (needed before the heavy steps: ${plan.minFreeGb} GB)`);
  const releaseDisk = freeDiskGb(path.parse(plan.root).root);
  const workDisk = freeDiskGb(path.parse(DESKTOP).root);
  if (releaseDisk !== null && releaseDisk < 4) problems.push(`Only ${releaseDisk.toFixed(1)} GB free on ${path.parse(plan.root).root} (a release needs about 4 GB).`);
  if (workDisk !== null && workDisk < 1.5) problems.push(`Only ${workDisk.toFixed(1)} GB free on ${path.parse(DESKTOP).root} (the builds and app-bundle need about 1.5 GB).`);
  if (plan.runs('libs') && watching) notes.push('the libraries\' watch is running: their dist is current, so they are not built again.');

  say(`Release: server ${plan.server} + app ${plan.app} → ${plan.day}${plan.resuming ? `   (resuming at ${plan.from})` : ''}`);
  for (const note of notes) say(`  · ${note}`);
  if (!plan.dryRun) keepTranscript(path.join(plan.logs, 'release.log'));
  if (problems.length) {
    for (const problem of problems) say(`✗ ${problem}`);
    process.exit(1);
  }
  if (plan.dryRun) {
    say(`  steps: ${STEPS.filter((step) => plan.runs(step)).join(' → ')}`);
    say(`  logs:  ${plan.logs}`);
    say('Dry run: nothing built.');
    return;
  }

  fs.mkdirSync(plan.logs, { recursive: true });
  const node = process.execPath;
  /** @type {[string, string][]} */
  const timings = [];
  const done = (/** @type {string} */ label, /** @type {number} */ since, /** @type {string} */ extra = '') => {
    timings.push([label, duration(Date.now() - since)]);
    say(`✓ ${label} — ${duration(Date.now() - since)}${extra ? `   ${extra}` : ''}`);
  };

  // The packaging check is seconds, and it caught an installer that could not start.
  if (plan.runs('installer')) {
    const since = Date.now();
    runStep(plan, plan.from, '0-packaging-test.log', [{ cmd: node, args: ['--test', 'test/packaging.test.js'], cwd: DESKTOP }]);
    done('packaging test', since);
  }

  if (plan.runs('libs')) {
    const since = Date.now();
    if (watching) {
      timings.push(['libraries', 'watch running — not rebuilt']);
      say('· libraries — the watch keeps them built; skipped');
    } else {
      runStep(plan, 'libs', '1-libs.log', [{ cmd: node, args: ['tools/build.mjs'], cwd: LIBS }]);
      done('libraries', since);
    }
  }

  if (plan.runs('backend')) {
    const since = Date.now();
    const nest = path.join('node_modules', '@nestjs', 'cli', 'bin', 'nest.js');
    runStep(plan, 'backend', '2-backend.log', [
      { cmd: node, args: [nest, 'build', 'lab'], cwd: BACKEND },
      { cmd: node, args: [nest, 'build', 'whatsapp'], cwd: BACKEND },
    ]);
    done('lab API + WhatsApp gateway', since);
  }

  if (plan.runs('lab')) {
    const since = Date.now();
    const log = runStep(plan, 'lab', '3-lab.log', [{ cmd: node, args: [path.join('node_modules', '@angular', 'cli', 'bin', 'ng.js'), 'build', 'lab'], cwd: WORKSPACE }]);
    const { labBuildProblem } = require('./lab-build');
    const problem = labBuildProblem(path.join(WORKSPACE, 'dist', 'lab', 'browser'));
    if (problem) fail(plan, 'lab', log, problem);
    done('lab app (production)', since);
  }

  if (plan.runs('server')) {
    enoughMemory(plan, 'server');
    const since = Date.now();
    runStep(plan, 'server', `4-server-bundle-${plan.server}.log`, [
      {
        cmd: node,
        args: ['tools/build-server-bundle.js', `--version=${plan.server}`, `--out=${plan.serverDir}`, `--sign-key=${plan.key}`, `--kid=${plan.kid}`, `--mongodb=${plan.mongodb}`],
        cwd: DESKTOP,
      },
    ]);
    done(`server bundle ${plan.server}`, since, '(signed, bytecode)');
  }

  if (plan.runs('media')) {
    const since = Date.now();
    const log = runStep(plan, 'media', '5-media.log', [
      { cmd: node, args: ['tools/bundle-server.js', `--bundle=${plan.serverDir}`, `--winsw=${plan.winsw}`], cwd: DESKTOP },
      { cmd: node, args: ['tools/bundle-lab.js'], cwd: DESKTOP },
    ]);
    const report = spawnSync(node, ['tools/bundle-server.js', '--report'], { cwd: DESKTOP, encoding: 'utf8' }).stdout.trim();
    fs.appendFileSync(log, `\n${report}\n`);
    if (!report.includes(`server ${plan.server} with MongoDB`) || /LIGHT|WITHOUT/.test(report)) fail(plan, 'media', log, `the installer would not carry server ${plan.server} whole: ${report}`);
    done('into the app', since);
  }

  if (plan.runs('installer')) {
    enoughMemory(plan, 'installer');
    const since = Date.now();
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE; // set in VS Code's shells; electron must run as itself
    runStep(plan, 'installer', `6-installer-${plan.app}.log`, [
      // One string: Node warns about arguments passed beside a shell.
      { cmd: `npm version ${plan.app} --no-git-tag-version --allow-same-version`, args: [], cwd: DESKTOP, shell: true },
      { cmd: node, args: [path.join('node_modules', 'electron-builder', 'cli.js'), '--win', `--config.directories.output=${plan.installerDir}`], cwd: DESKTOP, env },
    ]);
    done(`installer ${plan.app}`, since);
  }

  // ----- what was built is what was meant -----------------------------------------------
  const since = Date.now();
  const { verifyBundle } = require('../server/bundle');
  const { labBuildProblem } = require('./lab-build');
  const resources = path.join(plan.installerDir, 'win-unpacked', 'resources');
  if (!fs.existsSync(plan.installerExe)) fail(plan, 'verify', '', `no ${plan.installerExe}`);
  const carried = await verifyBundle(path.join(resources, 'server-media', 'server'), { contents: true });
  if (!carried.ok) fail(plan, 'verify', '', `the server inside the installer does not verify: ${carried.reason}${'detail' in carried && carried.detail ? ` (${carried.detail})` : ''}`);
  if (!carried.signed) fail(plan, 'verify', '', 'the server inside the installer is not signed');
  if (carried.manifest.version !== plan.server) fail(plan, 'verify', '', `the installer carries server ${carried.manifest.version}, not ${plan.server}`);
  for (const dir of [path.join(resources, 'lab'), path.join(plan.serverDir, 'lab')]) {
    const problem = labBuildProblem(dir);
    if (problem) fail(plan, 'verify', '', problem);
  }
  done('verified', since, `(server ${plan.server} signed, ${Object.keys(carried.manifest.files).length} files; both lab copies production)`);

  // ----- the record --------------------------------------------------------------------
  const size = `${(fs.statSync(plan.installerExe).size / 1024 / 1024).toFixed(0)} MB`;
  const summary = path.join(plan.day, `release-${plan.app}.txt`);
  const publish = `npm run release:publish -- --installer="${plan.installerExe}" --key=<release key on its media> --kid=${plan.kid} --notes-ar="…" --notes-en="…" --upload`;
  const symbols = `npm run symbols:upload -- --symbols="${plan.symbolsDir}"`;
  fs.writeFileSync(
    summary,
    [
      `Space Lab release — built ${new Date().toISOString()} in ${duration(Date.now() - started)}${plan.resuming ? ` (resumed at ${plan.from})` : ''}`,
      '',
      `installer ${plan.app}: ${plan.installerExe} (${size})`,
      `server ${plan.server}:  ${plan.serverDir}`,
      `symbols:       ${plan.symbolsDir}  — keep with the release, never ship`,
      `logs:          ${plan.logs}`,
      '',
      'built from:',
      `  Front Apps  ${gitState(WORKSPACE)}`,
      `  space-sass  ${gitState(BACKEND)}`,
      `  space-libs  ${gitState(LIBS)}`,
      '',
      'steps:',
      ...timings.map(([label, time]) => `  ${label}: ${time}`),
      '',
      'NOT published. When it is decided:',
      `  ${publish}`,
      `  ${symbols}`,
      '',
    ].join('\n'),
  );

  say(`Built in ${duration(Date.now() - started)} — NOT published`);
  say(`  installer  ${plan.installerExe} (${size})`);
  say(`  server     ${plan.serverDir}`);
  say(`  summary    ${summary}`);
}

if (require.main === module) {
  main().catch((error) => {
    say(`✗ ${error instanceof Error ? error.message : String(error)}`);
    process.exit(1);
  });
}

module.exports = { STEPS, parseVersion, compareVersions, nextPatch, builtReleases, newest, isNgServe, isTestRun, isLibsWatch, readFlags, planRelease, duration, localDay };
