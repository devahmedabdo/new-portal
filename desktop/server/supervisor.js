// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { apiEntry, backupEntry, loadServerConfig, paths, writeAtomic } = require('./config');
const { backupDue, nextRun, scheduleProblems } = require('./backup-schedule');
const { backupsIn, copyInto, destinationProblems, locateFolder, pruneFolder } = require('./backup-targets');
const { DriveError, readLink, syncDrive } = require('./gdrive');
const { getHealth, getLocal } = require('./local-http');
const { BRANCH_PUSHED, branchApiEnv, isBranch, preImageNames } = require('./branch');
const { COPY_PUSHED, copyApiEnv, enablePreImages, isCopy } = require('./copy');
const { ManagedMongo, waitForPort } = require('./mongo');
const { ensureInstallationKey, ensureKeyFile, ensureSecrets, restrict } = require('./secrets');
const { ensureGatewayIdentity, readableFingerprint } = require('./cert');
const { startGateway } = require('./gateway');
const { PairingStore } = require('./pairing');
const { EXIT_CODE: REFUSED_FILES, readRefusal, verifyInstalled } = require('./integrity');
const { WhatsappGateway, gatewayEnv, labApiWhatsappEnv, whatsappAllowed } = require('./whatsapp');
const { SpaceLink, linkAllowed, linkSite, LINK_FEATURE } = require('./space-link');
const { tunnelHeaders } = require('./space-link-request');
const { linkAddress, linkRelay, platformApi } = require('../src/shared/platform');

/**
 * The offline laboratory server: what the Windows service runs.
 *
 * It keeps two processes alive — MongoDB and the lab API — and a third, the
 * WhatsApp gateway, while the licence includes WhatsApp (whatsapp.js); and it
 * does the chores a server needs and nobody remembers: backups on the
 * laboratory's schedule — made up for when the PC was off — copied to its
 * other places (a stick, a disk, its Google Drive: D34), old ones pruned, the
 * disk watched, and a `status.json` the desktop app reads
 * to say how the server is. It runs whether or not anyone has the app open.
 *
 *  - A process that exits is started again after a pause that grows with each
 *    quick failure (1 s, 2 s, 4 s … up to a minute), so a fault that recurs at
 *    once does not spin; a process that stayed up five minutes starts over at 1 s.
 *  - An API that stops answering `/health` three times running is restarted.
 *    One that answers "degraded" (no laboratory yet, disk low) is left running:
 *    restarting would not fix it, and the reason is in the status.
 *  - Stopping is orderly: the API is asked to close over IPC (Windows has no
 *    signal to send it), then MongoDB is shut down by command, not killed.
 */

const HEALTH_EVERY_MS = 15_000;
const HEALTH_FAILURES_BEFORE_RESTART = 3;
const STABLE_AFTER_MS = 5 * 60_000;
const DISK_WARNING_BYTES = 2 * 1024 ** 3;
/** How often the server asks itself whether a backup is due (D34): a missed one is noticed within a minute of waking. */
const BACKUP_TICK_MS = 60_000;
/** The first look after a start — once the laboratory is up, so a backup made up for does not slow its opening. */
const BACKUP_FIRST_LOOK_MS = 2 * 60_000;
/** A destination that failed (Drive unreachable, a disk full) is tried again after this; a stick not plugged in, every tick. */
const COPY_RETRY_MS = 10 * 60_000;
/** What the Drive holds is listed again this often, for the restore list, even with nothing new to upload. */
const DRIVE_LIST_EVERY_MS = 6 * 60 * 60_000;
/** The most devices Space Link may link (D38): a sanity bound, not a price. */
const LINK_MAX_DEVICES = 50;
/** The PCs a branch copy (D37) lets pair, unless server.json's gateway.maxDevices says otherwise. */
const COPY_MAX_DEVICES = 25;

/** The pause before restart number `attempt` (0-based): 1 s doubling to a minute. */
function backoff(attempt) {
  return Math.min(60_000, 1000 * 2 ** Math.max(0, attempt));
}

/**
 * The next time a daily `HH:MM` falls, strictly after `now`.
 * @param {string} time
 * @param {Date} now
 */
function nextDailyRun(time, now) {
  const [hours, minutes] = time.split(':').map(Number);
  const next = new Date(now);
  next.setHours(hours, minutes, 0, 0);
  if (next <= now) next.setDate(next.getDate() + 1);
  return next;
}

/**
 * The backups to delete so that the newest `keep` remain. Backup names sort by
 * time (`space-lab-<ISO time>.slbackup`).
 * @param {string[]} names
 * @param {number} keep
 */
/** The server bundle's version (`../manifest.json`), or null outside one. */
function readBundleVersion() {
  try {
    return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'manifest.json'), 'utf8')).version ?? null;
  } catch {
    return null;
  }
}

/** A file's modification time, or null when it cannot be read. @param {string} file */
function fileMtime(file) {
  try {
    return fs.statSync(file).mtimeMs;
  } catch {
    return null;
  }
}

function backupsToPrune(names, keep) {
  const backups = names.filter((name) => /^space-lab-.*\.slbackup$/.test(name)).sort();
  return backups.slice(0, Math.max(0, backups.length - keep));
}

/** A log file that rolls over at `maxBytes`, keeping `keep` old ones. */
class RollingLog {
  /** @param {string} file @param {{ maxBytes?: number, keep?: number }} [options] */
  constructor(file, { maxBytes = 10 * 1024 * 1024, keep = 5 } = {}) {
    this.file = file;
    this.maxBytes = maxBytes;
    this.keep = keep;
    fs.mkdirSync(path.dirname(file), { recursive: true });
  }

  /** @param {string} text */
  write(text) {
    try {
      if (fs.existsSync(this.file) && fs.statSync(this.file).size + text.length > this.maxBytes) this.roll();
      fs.appendFileSync(this.file, text);
    } catch {
      // A log that cannot be written must never take the server down.
    }
  }

  /** @param {string} line */
  line(line) {
    this.write(`${new Date().toISOString()} ${line}\n`);
  }

  roll() {
    for (let i = this.keep - 1; i >= 1; i--) {
      const from = `${this.file}.${i}`;
      if (fs.existsSync(from)) fs.renameSync(from, `${this.file}.${i + 1}`);
    }
    fs.renameSync(this.file, `${this.file}.1`);
  }
}

/**
 * What status.json records of a /health check. The HTTP status code is the
 * verdict and is written LAST: the API's body has a `status` of its own
 * (`"ok"` / `"degraded"`), and spread after the code it replaced 200 with
 * "ok" — so a healthy server reported itself `degraded`, and the app said
 * "the laboratory's server has a problem", on every offline laboratory.
 *
 * @param {string} at
 * @param {{ status: number, body: any } | null} health
 */
function healthRecord(at, health) {
  if (!health) return { at, status: null };
  const body = health.body && typeof health.body === 'object' ? health.body : {};
  return { at, ...body, status: health.status };
}

/** @typedef {{ reason: string, file: string | null, at: string }} Damage */

class Supervisor {
  /**
   * @param {{ dataDir: string, config: import('./config').ServerConfig, driver: any, now?: () => Date,
   *   verify?: (() => Promise<{ ok: true, checked: number, ms: number } | { ok: false, reason: string, file: string | null }>) | null }} options
   *   `verify`: the start-up check of the program files (integrity.js) — from a
   *   bundle, its own; from a repository, none. A test may pass another.
   */
  constructor({ dataDir, config, driver, now = () => new Date(), verify }) {
    this.paths = paths(dataDir);
    this.config = config;
    this.driver = driver;
    this.now = now;
    this.log = new RollingLog(path.join(this.paths.logs, 'server.log'));
    this.apiLog = new RollingLog(path.join(this.paths.logs, 'api.log'));
    this.stopping = false;
    /** @type {import('node:child_process').ChildProcess | null} */
    this.api = null;
    this.apiStartedAt = 0;
    this.apiRestarts = 0;
    this.mongoRestarts = 0;
    this.mongoStartedAt = 0;
    this.healthFailures = 0;
    /** @type {any} */
    this.lastHealth = null;
    /** @type {{ at: string, ok: boolean, file?: string, error?: string } | null} */
    this.lastBackup = this.readState().lastBackup ?? null;
    /** A backup being made, and copies being sent (D34): neither starts twice. */
    this.backingUp = false;
    this.copying = false;
    /** A branch server's pre-images being turned on (D40), and what last failed — said once, not at every check. */
    this.preImaging = false;
    this.preImageFailure = '';
    /** server.json as last read: the backup settings are taken again when it changes, with no restart. */
    this.configMtime = fileMtime(this.paths.config);
    /** @type {NodeJS.Timeout[]} */
    this.timers = [];
    this.secrets = ensureSecrets(this.paths.secretsFile, (line) => this.log.line(line));
    ensureKeyFile(this.paths.keyFile, (line) => this.log.line(line));
    ensureInstallationKey(this.paths.installationKey, (line) => this.log.line(line));
    /** @type {any} */
    this.license = null;
    /** @type {any} */
    this.migration = null;
    // The version this supervisor belongs to: its bundle's manifest (none when run from the repository).
    this.version = readBundleVersion();
    this.verify = verify !== undefined ? verify : this.version !== null ? () => verifyInstalled(path.join(__dirname, '..')) : null;
    /**
     * Set when the program files do not match their release — found at start,
     * or by a process that refused to load one. The API is not started again:
     * the same files would be refused the same way. Repair (update.js repair)
     * restarts the service, and with it this.
     * @type {Damage | null}
     */
    this.damaged = null;
    this.mongo = new ManagedMongo({
      binary: config.mongod.binary,
      dbPath: this.paths.db,
      port: config.mongod.port,
      replSet: config.mongod.replSet,
      keyFile: this.paths.keyFile,
      logFile: path.join(this.paths.logs, 'mongod.log'),
      driver,
      secrets: this.secrets,
      database: config.database,
      whatsappDatabase: config.whatsapp.database,
      log: (line) => this.log.line(line),
    });
    /** Space Link (D38, space-link.js): the tunnel while it runs, and the devices linked through it (kept while it is off). */
    /** @type {SpaceLink | null} */
    this.link = null;
    this.linkDevices = new PairingStore(this.paths.linkDevices, { maxDevices: () => LINK_MAX_DEVICES });
    this.whatsappLog = new RollingLog(path.join(this.paths.logs, 'whatsapp.log'));
    this.whatsapp = new WhatsappGateway({
      node: config.node,
      serverRoot: config.serverRoot,
      port: config.whatsapp.port,
      env: () =>
        gatewayEnv({
          inherited: this.inheritedEnv(),
          version: this.version,
          port: config.whatsapp.port,
          apiPort: config.api.port,
          mongoUri: this.mongo.whatsappUri(),
          mediaDir: this.paths.whatsapp,
          secrets: this.secrets,
        }),
      output: (text) => this.whatsappLog.write(text),
      log: (line) => this.log.line(line),
      backoff,
      onDamaged: (reason, file) => void this.markDamaged(reason, file),
    });
  }

  /**
   * What a child process inherits from the service. From a bundle, never the
   * test-only licence keys (honoured outside production only, and an installed
   * server is production); from a repository, a test may pass them.
   */
  inheritedEnv() {
    const { LICENSE_EXTRA_KEYS: _testKeys, ...inherited } = process.env;
    return this.version === null ? process.env : inherited;
  }

  readState() {
    try {
      return JSON.parse(fs.readFileSync(this.paths.state, 'utf8'));
    } catch {
      return {};
    }
  }

  /** @param {Record<string, unknown>} changes */
  writeState(changes) {
    writeAtomic(this.paths.state, JSON.stringify({ ...this.readState(), ...changes }, null, 2));
  }

  async start() {
    for (const dir of [this.paths.uploads, this.paths.exports, this.paths.backups, this.paths.logs, this.paths.scratch, this.paths.whatsapp]) fs.mkdirSync(dir, { recursive: true });
    this.log.line(`server: starting (data in ${this.paths.dataDir})`);
    this.mongo.on('exit', (code) => void this.onMongoExit(code));
    await this.startMongo();
    if (!this.readState().mongoInitialized) {
      await this.mongo.initialize();
      this.writeState({ mongoInitialized: true });
    }
    await this.mongo.ensureAppAccess();
    if (isCopy(this.config)) await this.preparePreImages(COPY_PUSHED, 'copy');
    // A branch server (D40): the day's work now; what its snapshot makes, from what /health lists (branchPreImages).
    else if (isBranch(this.config)) await this.preparePreImages(BRANCH_PUSHED, 'branch');
    await this.startApi();
    // Before the gateway opens: the licence sets how many PCs may pair.
    await this.readLicense();
    if (this.config.gateway.enabled) await this.startGateway();
    // And whether WhatsApp runs. Not awaited: the gateway takes a while to boot,
    // and the server is up without it.
    void this.syncWhatsapp();
    // And whether Space Link dials out.
    await this.syncLink();
    this.timers.push(setInterval(() => void this.checkHealth(), HEALTH_EVERY_MS));
    this.startBackups();
    await this.writeStatus();
  }

  async startMongo() {
    if (!this.config.mongod.managed) return;
    this.mongoStartedAt = Date.now();
    await this.mongo.start();
  }

  async onMongoExit(code) {
    if (this.stopping) return;
    this.log.line(`mongod: exited (${code}); restarting`);
    if (Date.now() - this.mongoStartedAt > STABLE_AFTER_MS) this.mongoRestarts = 0;
    await new Promise((resolve) => setTimeout(resolve, backoff(this.mongoRestarts++)));
    if (this.stopping) return;
    try {
      await this.startMongo();
      // The API reconnects by itself; its health shows when it has.
    } catch (error) {
      this.log.line(`mongod: could not start (${/** @type {Error} */ (error).message})`);
      void this.onMongoExit(null);
    }
    await this.writeStatus();
  }

  apiEnv() {
    const { api } = this.config;
    // An installed server's API is production, full stop: LICENSE_EXTRA_KEYS (test
    // licence keys) is honoured outside production only, so neither it nor a way to
    // leave production reaches the API from a bundle. From a repository, a test may.
    const fromRepository = this.version === null;
    return {
      ...this.inheritedEnv(),
      NODE_ENV: (fromRepository && process.env.SPACE_LAB_API_NODE_ENV) || 'production',
      // The bundle's version: the API stamps it on every answer, and the lab build
      // of the same bundle carries it too (space-lab-version.json) — the lab app
      // compares the two and says so when a page is older than the server (M1).
      ...(this.version ? { SPACE_LAB_VERSION: this.version } : {}),
      DEPLOYMENT_PROFILE: 'offline',
      PORT: String(api.port),
      BIND_HOST: api.bindHost,
      CORS_ORIGINS: api.corsOrigins.join(','),
      MONGO_URI: this.mongo.appUri(),
      JWT_SECRET: this.secrets.jwtSecret,
      STORAGE_UPLOAD_DIR: this.paths.uploads,
      EXPORT_STORAGE_DIR: this.paths.exports,
      // Its WhatsApp gateway on this PC (whatsapp.js, D28) — running only while the
      // licence includes WhatsApp; without the feature the API refuses before calling.
      ...labApiWhatsappEnv({ port: this.config.whatsapp.port, secrets: this.secrets }),
      LICENSE_FILE: this.paths.license,
      // Where it asks for a newer licence (POST /license/refresh, and by itself twice a
      // day): the platform. A released bundle cannot be pointed elsewhere. Not on a
      // branch copy (D37): it has no licence — the laboratory's plan comes from the cloud it copies.
      // A branch server (D40) has one of its own, and is told which laboratory, whose main is where.
      ...(isCopy(this.config) ? copyApiEnv(this.config) : { LICENSE_PLATFORM_URL: platformApi({ packaged: !fromRepository }), ...branchApiEnv(this.config) }),
      INSTALLATION_KEY_FILE: this.paths.installationKey,
      // Moving the laboratory online starts from a backup the API makes itself,
      // into backups\before-move-online (never pruned: not a nightly backup).
      BACKUP_KEYS_FILE: this.paths.backupKeys,
      BACKUP_DIR: this.paths.backups,
    };
  }

  /**
   * A branch copy's day's work is sent with the version each row had before the
   * branch changed it, and so is a branch server's (D40): MongoDB's pre-images,
   * which only the database's administrator may turn on (copy.js). At every
   * start, before the API — and, on a branch server, for what its API lists as
   * still without them (`branchPreImages`).
   *
   * @param {readonly string[]} names
   * @param {'copy' | 'branch'} what
   * @param {{ quiet?: boolean }} [options] said only when what failed changed
   */
  async preparePreImages(names, what, { quiet = false } = {}) {
    const driver = this.mongo.options.driver;
    let client;
    let said = '';
    let failure = '';
    try {
      client = await driver.MongoClient.connect(this.mongo.rootUri());
      const failed = await enablePreImages(client, this.config.database, names);
      said = failed.length ? `${what}: pre-images not set on ${failed.join('; ')}` : `${what}: pre-images on for ${what === 'copy' ? 'the day’s work' : names.join(', ')}`;
      failure = failed.length ? said : '';
    } catch (error) {
      said = failure = `${what}: could not set pre-images (${/** @type {Error} */ (error).message})`;
    } finally {
      await client?.close().catch(() => undefined);
    }
    // At a health check, the same failure again is not news.
    if (!(quiet && failure && failure === this.preImageFailure)) this.log.line(said);
    this.preImageFailure = failure;
  }

  /**
   * A branch server's collections still without pre-images, as its API lists
   * them at `/health` (`branch.preImagesWanted`): the snapshot makes most of
   * the laboratory's collections after the start. Turned on as the database's
   * administrator; the API lists none once they are on.
   *
   * @param {{ status: number, body: any } | null} health
   */
  async branchPreImages(health) {
    const wanted = preImageNames(health?.body?.branch?.preImagesWanted);
    if (!wanted.length || this.preImaging || this.stopping) return;
    this.preImaging = true;
    try {
      await this.preparePreImages(wanted, 'branch', { quiet: true });
    } finally {
      this.preImaging = false;
    }
  }

  /** @param {string} reason @param {string | null} file */
  async markDamaged(reason, file) {
    this.damaged = { reason, file, at: this.now().toISOString() };
    this.log.line(`program files: ${reason}${file ? ` (${file})` : ''} — the API is not started until the installation is repaired (update.js repair)`);
    await this.writeStatus();
  }

  async startApi() {
    if (this.damaged) return;
    if (this.verify) {
      const checked = await this.verify();
      if (!checked.ok) return this.markDamaged(checked.reason, checked.file);
      this.log.line(`program files: ${checked.checked} checked in ${checked.ms} ms`);
    }
    // The last of what the API said, for the refusal it writes on its way out (integrity.js).
    let said = '';
    const child = spawn(this.config.node, [apiEntry(this.config.serverRoot)], {
      cwd: this.config.serverRoot,
      env: this.apiEnv(),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    this.api = child;
    this.apiStartedAt = Date.now();
    this.healthFailures = 0;
    child.stdout?.on('data', (chunk) => this.apiLog.write(chunk.toString()));
    child.stderr?.on('data', (chunk) => {
      this.apiLog.write(chunk.toString());
      said = (said + chunk.toString()).slice(-4000);
    });
    child.on('exit', (code, signal) => void this.onApiExit(child, code, signal, () => said));
    this.log.line(`api: started (pid ${child.pid})`);
    await waitForPort(this.config.api.port, 120_000, () => child.exitCode === null).catch((error) => {
      this.log.line(`api: not listening yet (${error.message})`);
    });
  }

  /**
   * @param {import('node:child_process').ChildProcess} child
   * @param {number | null} code
   * @param {NodeJS.Signals | null} signal
   * @param {() => string} [said] what it wrote to stderr, last part
   */
  async onApiExit(child, code, signal, said = () => '') {
    if (this.api !== child) return;
    this.api = null;
    if (this.stopping) return;
    if (code === REFUSED_FILES) {
      // Its last line may still be in the pipe when it exits: read to the end of
      // stderr (a busy PC took more than 100 ms), but never wait on it for long.
      const stderr = child.stderr;
      if (stderr && !stderr.readableEnded) {
        await new Promise((resolve) => {
          const done = setTimeout(resolve, 2000);
          stderr.once('end', () => {
            clearTimeout(done);
            resolve(undefined);
          });
        });
      }
      const refusal = readRefusal(said());
      return this.markDamaged(refusal?.reason ?? 'refused-at-load', refusal?.file ?? null);
    }
    this.log.line(`api: exited (${code ?? signal}); restarting`);
    if (Date.now() - this.apiStartedAt > STABLE_AFTER_MS) this.apiRestarts = 0;
    await new Promise((resolve) => setTimeout(resolve, backoff(this.apiRestarts++)));
    if (!this.stopping) await this.startApi();
    await this.writeStatus();
  }

  /**
   * The host gateway: the only part of the server on the network, and only on
   * a PC set up as a LAN host (setup --lan). See gateway.js.
   */
  async startGateway() {
    const { gateway, api } = this.config;
    const identity = ensureGatewayIdentity({ keyFile: this.paths.gatewayKey, certFile: this.paths.gatewayCert }, (line) => this.log.line(line), restrict);
    this.pairing = new PairingStore(this.paths.pairing, { maxDevices: () => this.maxDevices() });
    this.gateway = await startGateway({
      ...identity,
      port: gateway.port,
      bindHost: gateway.bindHost,
      apiPort: api.port,
      labRoot: gateway.labRoot,
      pairing: this.pairing,
      log: (line) => this.log.line(line),
      audit: (action, details) => void this.auditPairing(action, details),
    });
  }

  /**
   * A paired PC, in the laboratory's own audit log — where the people who
   * read the audit trail already look. A refused attempt stays in the server
   * log: it is noise in the laboratory's trail.
   */
  async auditPairing(action, details) {
    if (action !== 'paired') return;
    try {
      const client = await this.driver.MongoClient.connect(this.mongo.rootUri());
      try {
        const db = client.db();
        const lab = await db.collection('tenants').findOne({}, { projection: { _id: 1 } });
        const now = new Date();
        await db.collection('audit_logs').insertOne({
          action: 'create',
          module: 'connected_devices',
          entityId: new this.driver.ObjectId(String(details.deviceId)),
          ...(lab ? { tenantId: lab._id } : {}),
          newData: { deviceName: details.deviceName, pairedFrom: details.from, ...(details.via ? { via: details.via } : {}) },
          ip: details.from,
          userAgent: 'Space Lab Server (pairing)',
          createdAt: now,
          updatedAt: now,
        });
      } finally {
        await client.close();
      }
    } catch (error) {
      this.log.line(`pairing: could not write the audit entry (${/** @type {Error} */ (error).message})`);
    }
  }

  /**
   * How many PCs may be paired: the licence decides. A standalone licence
   * allows none on the network; a licence that is not usable allows no NEW
   * pairing (PCs already paired keep reaching a laboratory that is read-only).
   * `gateway.maxDevices` in server.json can only lower it.
   */
  maxDevices() {
    // A branch copy (D37): the branch's PCs, as many as server.json allows — an online laboratory's PCs are not counted by a licence.
    if (isCopy(this.config)) return this.config.gateway.maxDevices ?? COPY_MAX_DEVICES;
    const license = this.license;
    if (!license || (license.state !== 'valid' && license.state !== 'grace')) return 0;
    if (license.license?.edition === 'offline-standalone') return 0;
    const licensed = license.license?.limits?.maxDevices ?? null;
    const configured = this.config.gateway.maxDevices;
    if (licensed === null) return configured;
    return configured === null ? licensed : Math.min(licensed, configured);
  }

  /**
   * The API's own account of the licence (GET /license), and of a move online
   * (GET /offline-migration/summary), on this PC.
   */
  async readLicense() {
    const read = async (/** @type {string} */ route) => {
      const answer = await getLocal(this.config.api.port, route);
      // The API is down, or answered no JSON: keep what was last known.
      return answer && answer.status >= 200 && answer.status < 300 && answer.body ? answer.body : undefined;
    };
    this.license = (await read('/license')) ?? this.license;
    this.migration = (await read('/offline-migration/summary')) ?? this.migration;
  }

  /**
   * The WhatsApp gateway follows the licence (whatsapp.js): run while it is
   * usable and includes WhatsApp, stopped otherwise — and never on a server
   * whose program files are damaged, or once the laboratory has moved online.
   */
  async syncWhatsapp() {
    if (this.stopping) return;
    const moved = this.migration?.stage === 'completed';
    try {
      await this.whatsapp.sync(!this.damaged && !moved && whatsappAllowed(this.license));
    } catch (error) {
      this.log.line(`whatsapp: ${/** @type {Error} */ (error).message}`);
    }
  }

  /**
   * Space Link follows its switch and the licence (space-link.js, D38): dialling
   * out while it is on and the licence includes it — and never on a server whose
   * program files are damaged, once the laboratory has moved online, or without
   * the lab app's build to serve.
   */
  async syncLink() {
    if (this.stopping) return;
    const want = !this.linkOffReason();
    if (want && !this.link) this.startLink();
    else if (!want && this.link) await this.stopLink();
  }

  /** Why Space Link is not running, or null when it should. */
  linkOffReason() {
    // A branch server (D40) reaches its main THROUGH the main's Space Link, linked like a phone: its own
    // licence names the main's code, and a tunnel of its own would take the main's place (the relay refuses it too).
    if (isBranch(this.config) || this.license?.license?.edition === 'offline-branch') return 'branch';
    if (this.config.link?.enabled !== true) return 'switched-off';
    if (!linkAllowed(this.license)) return 'not-included';
    if (this.damaged) return 'damaged';
    if (this.migration?.stage === 'completed') return 'moved';
    if (!fs.existsSync(path.join(this.linkLabRoot(), 'index.html'))) return 'no-lab-build';
    return null;
  }

  /** The lab app's build it serves: the gateway's, or the installed version's through `current` (admin.js does the same). */
  linkLabRoot() {
    if (this.config.gateway.labRoot) return this.config.gateway.labRoot;
    return this.config.programDir ? path.join(path.dirname(this.config.programDir), 'lab') : '';
  }

  startLink() {
    const site = linkSite({
      labRoot: this.linkLabRoot(),
      apiPort: this.config.api.port,
      devices: this.linkDevices,
      labName: () => this.license?.license?.laboratory?.name ?? 'Space Lab',
      version: this.version,
      log: (line) => this.log.line(line),
      audit: (_action, details) => void this.auditPairing('paired', { ...details, via: 'space-link' }),
    });
    this.link = new SpaceLink({
      relayUrl: linkRelay({ packaged: this.version !== null }),
      site,
      // Fresh at every attempt: the licence may have been renewed, and a request is good for minutes only.
      headers: () => tunnelHeaders(fs.readFileSync(this.paths.license, 'utf8'), fs.readFileSync(this.paths.installationKey, 'utf8')),
      log: (line) => this.log.line(line),
      backoff,
    });
    this.log.line('space link: on');
    this.link.start();
  }

  async stopLink() {
    const link = this.link;
    this.link = null;
    await link?.stop();
    this.log.line(`space link: off (${this.linkOffReason() ?? 'stopping'})`);
  }

  /** What status.json says of Space Link: never a token, never a code. */
  linkStatus() {
    const off = this.linkOffReason();
    return {
      enabled: this.config.link?.enabled === true,
      allowed: linkAllowed(this.license),
      // Its yearly subscription's end (2026-12-04): the lab API leaves it out of `features` once past.
      until: (linkAllowed(this.license) && this.license?.license?.featureEnds?.[LINK_FEATURE]) || null,
      address: linkAddress(this.license?.license?.laboratory?.code),
      ...(this.link ? this.link.status() : { state: 'off', reason: off, since: null, connectedAt: null }),
      devices: this.linkDevices
        .devices()
        .filter((d) => !d.revokedAt)
        .map((d) => ({ id: d.id, name: d.name, pairedAt: d.pairedAt, lastSeenAt: d.lastSeenAt ?? null })),
      maxDevices: LINK_MAX_DEVICES,
    };
  }

  async checkHealth() {
    if (this.stopping || !this.api) return;
    const health = await getHealth(this.config.api.port);
    await this.readLicense();
    void this.syncWhatsapp();
    // Space Link's switch is taken within one check of This PC changing it.
    this.reloadBackupSettings();
    void this.syncLink();
    this.lastHealth = healthRecord(this.now().toISOString(), health);
    if (isBranch(this.config)) void this.branchPreImages(health);
    if (health) {
      this.healthFailures = 0;
    } else if (++this.healthFailures >= HEALTH_FAILURES_BEFORE_RESTART) {
      this.log.line(`api: no answer to ${this.healthFailures} health checks — restarting it`);
      this.healthFailures = 0;
      this.api?.kill(); // onApiExit starts it again
    }
    await this.writeStatus();
  }

  /**
   * Backups on their schedule (D34). Not one timer for the next 02:30 — that
   * fired into a sleeping PC, or never, and a PC switched off at night had no
   * backup at all — but a look every minute: due when a scheduled time passed
   * since the last good backup (backup-schedule.js), so a missed one is made
   * at the next start or wake; asked for from This PC (admin.js writes the
   * request); and, between backups, the copies a destination still lacks.
   */
  startBackups() {
    this.timers.push(setTimeout(() => void this.backupTick(), BACKUP_FIRST_LOOK_MS));
    this.timers.push(setInterval(() => void this.backupTick(), BACKUP_TICK_MS));
  }

  async backupTick() {
    if (this.stopping || this.backingUp) return;
    this.reloadBackupSettings();
    const asked = this.takeBackupRequest();
    const newest = backupsIn(this.paths.backups)[0] ?? null;
    // The newest file in backups\, or the last backup this server made: either one counts, so a
    // name this version does not read can never make it back up every minute.
    const made = this.lastBackup?.ok ? Date.parse(this.lastBackup.at) : NaN;
    const found = newest ? Date.parse(newest.at) : NaN;
    const lastGood = Number.isNaN(made) && Number.isNaN(found) ? null : new Date(Math.max(Number.isNaN(made) ? 0 : made, Number.isNaN(found) ? 0 : found));
    const due = asked
      ? 'asked'
      : backupDue({
          schedule: this.config.backup,
          lastGood,
          lastFailed: this.lastBackup && !this.lastBackup.ok ? new Date(this.lastBackup.at) : null,
          now: this.now(),
        });
    if (due) {
      this.log.line(`backup: ${due === 'asked' ? 'asked for on This PC' : due === 'first' ? 'none made yet' : `a scheduled time passed since the last (${newest?.name})`}`);
      await this.backup();
    } else {
      await this.copyToDestinations();
    }
  }

  /**
   * The settings This PC changes, taken again when server.json changed (admin.js
   * writes it, elevated): the backups' (a bad one is logged and left) and Space
   * Link's switch.
   */
  reloadBackupSettings() {
    const mtime = fileMtime(this.paths.config);
    if (mtime === null || mtime === this.configMtime) return;
    this.configMtime = mtime;
    try {
      const stored = loadServerConfig(this.paths.dataDir);
      if (stored.link.enabled !== (this.config.link?.enabled === true)) {
        this.config = { ...this.config, link: stored.link };
        this.log.line(`space link: switched ${stored.link.enabled ? 'on' : 'off'} on This PC`);
        void this.syncLink().then(() => this.writeStatus());
      }
      const backup = stored.backup;
      const problems = [...scheduleProblems(backup), ...destinationProblems(backup.destinations)];
      if (problems.length) {
        this.log.line(`backup: new settings not taken — ${problems.join('; ')}`);
        return;
      }
      if (JSON.stringify(backup) === JSON.stringify(this.config.backup)) return;
      this.config = { ...this.config, backup };
      this.log.line(`backup: settings now ${backup.enabled ? `${backup.every} from ${backup.time}, keeping ${backup.keep}` : 'off'}; ${backup.destinations.length} other place(s)`);
      void this.writeStatus();
    } catch (error) {
      this.log.line(`backup: could not read the settings (${/** @type {Error} */ (error).message})`);
    }
  }

  /** "Back up now", once: the request file is taken away as it is read. */
  takeBackupRequest() {
    try {
      fs.rmSync(this.paths.backupRequest);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * The newest backup to every destination that lacks it (D34), the oldest
   * beyond each one's `keep` removed there. Never throws: what went wrong is
   * the destination's record, in state.json and status.json.
   *
   * @param {{ force?: boolean }} [options] `force`: a new backup was just made — try every destination now
   */
  async copyToDestinations({ force = false } = {}) {
    const destinations = this.config.backup.destinations ?? [];
    if (this.copying || this.stopping || !destinations.length) return;
    this.copying = true;
    try {
      const newest = backupsIn(this.paths.backups)[0] ?? null;
      for (const destination of destinations) {
        const before = (this.readState().destinations ?? {})[destination.id] ?? null;
        if (!force && !this.copyWanted(destination, before, newest)) continue;
        const after = await this.copyTo(destination, before, newest);
        this.writeState({ destinations: { ...(this.readState().destinations ?? {}), [destination.id]: after } });
        await this.writeStatus();
      }
    } finally {
      this.copying = false;
    }
  }

  /**
   * @param {import('./backup-targets').Destination} destination
   * @param {any} before its record from the last round
   * @param {{ name: string } | null} newest
   */
  copyWanted(destination, before, newest) {
    if (!before) return true;
    const since = this.now().getTime() - Date.parse(before.checkedAt);
    const hasNewest = !newest || before.file === newest.name;
    if (before.ok && hasNewest) return destination.kind === 'gdrive' && since > DRIVE_LIST_EVERY_MS;
    // Plugging the stick in is enough: a folder not connected is looked for every minute.
    return before.ok || before.reason === 'not-connected' || since > COPY_RETRY_MS;
  }

  /**
   * One destination's round: the newest backup there, the oldest gone.
   *
   * @param {import('./backup-targets').Destination} destination
   * @param {any} before
   * @param {{ name: string, file: string } | null} newest
   */
  async copyTo(destination, before, newest) {
    const checkedAt = this.now().toISOString();
    const kept = { file: before?.file ?? null, copiedAt: before?.copiedAt ?? null };
    const copied = () => (newest ? { file: newest.name, copiedAt: kept.file === newest.name ? kept.copiedAt ?? checkedAt : checkedAt } : kept);
    try {
      if (destination.kind === 'folder') {
        const dir = locateFolder(destination);
        if (!dir) return { ...kept, checkedAt, ok: false, reason: 'not-connected' };
        if (newest && !fs.existsSync(path.join(dir, newest.name))) {
          await copyInto(dir, newest.file);
          this.log.line(`backup: ${newest.name} copied to ${dir}`);
        }
        for (const name of pruneFolder(dir, destination.keep)) this.log.line(`backup: removed ${name} from ${dir} (keeping the newest ${destination.keep} there)`);
        return { ...copied(), checkedAt, ok: true, where: dir, count: backupsIn(dir).length };
      }
      const link = readLink(this.paths.backupDrive);
      if (!link) return { ...kept, checkedAt, ok: false, reason: 'not-linked' };
      const result = await syncDrive({ link, folderId: this.readState().driveFolderId ?? null, newest, keep: destination.keep });
      this.writeState({ driveFolderId: result.folderId, driveIndex: { account: link.account, listedAt: checkedAt, backups: result.backups } });
      if (result.uploaded) this.log.line(`backup: ${result.uploaded.name} uploaded to Google Drive (${link.account})`);
      for (const name of result.removed) this.log.line(`backup: removed ${name} from Google Drive (keeping the newest ${destination.keep} there)`);
      return { ...copied(), checkedAt, ok: true, count: result.backups.length };
    } catch (error) {
      const reason = error instanceof DriveError ? error.reason : 'failed';
      const message = /** @type {Error} */ (error).message;
      this.log.line(`backup: copy to ${destination.kind === 'folder' ? destination.path : 'Google Drive'} FAILED — ${message}`);
      return { ...kept, checkedAt, ok: false, reason, error: message };
    }
  }

  /** One backup now, then the oldest beyond `keep` removed, then the copies (D34). Never throws. */
  async backup() {
    if (this.backingUp) return this.lastBackup;
    this.backingUp = true;
    await this.writeStatus();
    try {
      await this.makeBackup();
    } finally {
      this.backingUp = false;
    }
    await this.writeStatus();
    if (this.lastBackup?.ok) void this.copyToDestinations({ force: true });
    return this.lastBackup;
  }

  async makeBackup() {
    const at = this.now().toISOString();
    if (!fs.existsSync(this.paths.backupKeys)) {
      this.lastBackup = { at, ok: false, error: 'Backups are not set up: no backup key yet (run the setup with a recovery passphrase).' };
      this.log.line(`backup: ${this.lastBackup.error}`);
      return this.lastBackup;
    }
    const result = await new Promise((resolve) => {
      let out = '';
      let err = '';
      const child = spawn(
        this.config.node,
        [backupEntry(this.config.serverRoot), 'create', `--keys=${this.paths.backupKeys}`, `--out=${this.paths.backups}`, `--uploads=${this.paths.uploads}`],
        { cwd: this.config.serverRoot, env: { ...process.env, MONGO_URI: this.mongo.rootUri() }, windowsHide: true },
      );
      child.stdout.on('data', (chunk) => (out += chunk));
      child.stderr.on('data', (chunk) => (err += chunk));
      child.on('exit', (code) => resolve({ code, out, err }));
    });
    try {
      if (result.code !== 0) throw new Error(JSON.parse(result.err.trim().split('\n').pop() ?? '{}').error ?? `exit ${result.code}`);
      const summary = JSON.parse(result.out.trim().split('\n').pop() ?? '{}');
      this.lastBackup = { at, ok: true, file: summary.file };
      this.log.line(`backup: ${path.basename(summary.file)} — ${summary.documents} documents, ${summary.files} files`);
      for (const name of backupsToPrune(fs.readdirSync(this.paths.backups), this.config.backup.keep)) {
        fs.rmSync(path.join(this.paths.backups, name), { force: true });
        this.log.line(`backup: removed ${name} (keeping the newest ${this.config.backup.keep})`);
      }
    } catch (error) {
      this.lastBackup = { at, ok: false, error: /** @type {Error} */ (error).message };
      this.log.line(`backup: FAILED — ${this.lastBackup.error}`);
    }
    this.writeState({ lastBackup: this.lastBackup });
    await this.writeStatus();
    return this.lastBackup;
  }

  async diskFree() {
    try {
      const stats = await fs.promises.statfs(this.paths.dataDir);
      return Number(stats.bavail) * Number(stats.bsize);
    } catch {
      return null;
    }
  }

  /**
   * The backups as This PC → Backups shows them (D34): the schedule, the last
   * one, the next, and each destination's last round — and what the Drive
   * holds, by name and id, for the restore list (the desktop app cannot read
   * the Drive's key, and needs no administrator rights to list it this way).
   */
  backupStatus() {
    const { backup } = this.config;
    const state = this.readState();
    const records = state.destinations ?? {};
    return {
      enabled: backup.enabled,
      every: backup.every,
      time: backup.time,
      weekday: backup.weekday,
      keep: backup.keep,
      last: this.lastBackup,
      next: backup.enabled ? nextRun(backup, this.now()).toISOString() : null,
      running: this.backingUp,
      requested: fs.existsSync(this.paths.backupRequest),
      destinations: backup.destinations.map((d) => ({
        id: d.id,
        kind: d.kind,
        keep: d.keep,
        ...(d.kind === 'folder' ? { path: d.path } : { account: d.account }),
        last: records[d.id] ?? null,
      })),
      drive: backup.destinations.some((d) => d.kind === 'gdrive') ? state.driveIndex ?? null : null,
    };
  }

  /** What the desktop app shows. No secrets, no patient data. */
  async writeStatus() {
    const free = await this.diskFree();
    const healthy = this.lastHealth?.status === 200;
    const status = {
      version: this.version,
      state: this.stopping
        ? 'stopping'
        : this.damaged
          ? 'damaged'
          : !this.api || (this.config.mongod.managed && !this.mongo.running)
            ? 'starting'
            : healthy
              ? 'running'
              : 'degraded',
      // Program files that do not match their release: which, and since when (integrity.js).
      damaged: this.damaged,
      at: this.now().toISOString(),
      api: { pid: this.api?.pid ?? null, port: this.config.api.port, restarts: this.apiRestarts, health: this.lastHealth },
      mongo: { pid: this.mongo.pid, running: this.mongo.running, restarts: this.mongoRestarts },
      disk: { freeBytes: free, low: free !== null && free < DISK_WARNING_BYTES },
      backup: this.backupStatus(),
      license: this.license
        ? { state: this.license.state, daysRemaining: this.license.daysRemaining, edition: this.license.license?.edition ?? null, expiresAt: this.license.license?.expiresAt ?? null }
        : null,
      // Moving online, or moved: where the laboratory went (no key, no person).
      migration: this.migration?.stage
        ? { stage: this.migration.stage, frozen: !!this.migration.frozen, movedTo: this.migration.movedTo ?? null, api: this.migration.api ?? null }
        : null,
      // Whether the licence lets WhatsApp run, and whether its gateway does.
      whatsapp: this.whatsapp.status(),
      // Space Link (D38): on or off, connected or why not, its address, the devices linked.
      link: this.linkStatus(),
      // Names and dates of the paired PCs, never their tokens: the desktop app
      // lists them without needing administrator rights.
      gateway: this.gateway
        ? {
            enabled: true,
            port: this.config.gateway.port,
            fingerprint: readableFingerprint(this.gateway.fingerprint),
            // Where client PCs reach it: by this PC's NAME first — a PC paired by name keeps working when
            // the router hands this one another address — then by each network address. The
            // certificate names both (cert.js), and a client pins whichever it was paired with.
            addresses: [
              `https://${require('node:os').hostname().toLowerCase()}:${this.config.gateway.port}`,
              ...Object.values(require('node:os').networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => `https://${a.address}:${this.config.gateway.port}`),
            ],
            devices: (this.pairing?.devices() ?? []).filter((d) => !d.revokedAt).map((d) => ({ id: d.id, name: d.name, pairedAt: d.pairedAt })),
            maxDevices: this.maxDevices(),
          }
        : { enabled: false },
    };
    try {
      writeAtomic(this.paths.status, JSON.stringify(status, null, 2));
    } catch {
      // Status is a courtesy; never fatal.
    }
    return status;
  }

  async stop() {
    if (this.stopping) return;
    this.stopping = true;
    this.log.line('server: stopping');
    for (const timer of this.timers) clearTimeout(timer);
    // The network side first: nothing new comes in while the rest stops.
    await this.link?.stop();
    await this.gateway?.close();
    // WhatsApp before the API: its sockets closed cleanly, and its last receipts
    // still have an API to go to.
    await this.whatsapp.stop();
    const api = this.api;
    if (api && api.exitCode === null) {
      const exited = new Promise((resolve) => api.once('exit', resolve));
      api.send?.('shutdown');
      const done = await Promise.race([exited.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), 20_000))]);
      if (!done) {
        this.log.line('api: did not stop in time — killing it');
        api.kill();
        await exited;
      }
    }
    await this.mongo.stop();
    await this.writeStatus();
    this.log.line('server: stopped');
  }
}

module.exports = { Supervisor, RollingLog, backoff, nextDailyRun, backupsToPrune, getHealth, healthRecord };
