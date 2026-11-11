// @ts-check
'use strict';

const fs = require('node:fs');
const { spawn } = require('node:child_process');

const { whatsappEntry } = require('./config');
const { waitForPort } = require('./mongo');
const { EXIT_CODE: REFUSED_FILES, readRefusal } = require('./integrity');

/**
 * The WhatsApp gateway on an offline laboratory's server (ARCHITECTURE.md D28):
 * the cloud's `apps/whatsapp`, run by the supervisor beside the lab API, so a
 * laboratory on its own server sends results on WhatsApp as one online does.
 *
 *  - It runs ONLY while the licence allows it: usable (valid or grace) and
 *    including `integrations.whatsapp` (or every feature). The supervisor reads
 *    the licence at start and at every health check (15 s), so a licence that
 *    gains the feature starts the gateway within seconds, and one that loses it
 *    stops it. A laboratory that never bought WhatsApp never pays its memory.
 *  - It is on 127.0.0.1 only and its one caller is the lab API, with a key the
 *    supervisor generated (secrets.js) and the gateway sets up for itself at
 *    every start (`WA_PROVISION_*`); its receipts go back to the lab API's
 *    webhook, signed with a secret made the same way. Nobody signs in to it.
 *  - Its data is its own database (`whatsapp`, its own MongoDB user) — the
 *    linked phone's session and its outbox — never the laboratory's; it is not
 *    in the laboratory's backups. Lost (a restore on another PC), the
 *    laboratory links its number again with a QR: its own send log is in its
 *    database and is kept.
 *  - It needs the internet only to reach WhatsApp. Without it, sends wait in
 *    its outbox and leave when the PC is back online — the lab app already says
 *    "queued until the number reconnects".
 *
 * Its lifecycle is the API's: restarted after a pause that grows with each
 * quick failure, asked to stop over IPC, and a refusal of its program files
 * (integrity.js) makes the whole server `damaged`.
 */

/** The plan feature (backend `Feature.INTEGRATIONS_WHATSAPP`). */
const FEATURE = 'integrations.whatsapp';
const STABLE_AFTER_MS = 5 * 60_000;
const STOP_TIMEOUT_MS = 20_000;

/**
 * Whether the licence lets this server run WhatsApp.
 * @param {any} license `GET /license`'s answer, or null when unknown
 */
function whatsappAllowed(license) {
  if (!license || (license.state !== 'valid' && license.state !== 'grace')) return false;
  const features = license.license?.features;
  return features === 'all' || (Array.isArray(features) && features.includes(FEATURE));
}

/**
 * What the lab API needs to reach its gateway. Given whether or not the gateway
 * runs: the lab API is not restarted when the licence changes, and while the
 * feature is absent the API refuses WhatsApp (402) before it ever calls.
 * @param {{ port: number, secrets: import('./secrets').Secrets }} options
 */
function labApiWhatsappEnv({ port, secrets }) {
  return {
    WA_GATEWAY_URL: `http://127.0.0.1:${port}`,
    WA_GATEWAY_API_KEY: secrets.whatsappApiKey,
    WA_GATEWAY_WEBHOOK_SECRET: secrets.whatsappWebhookSecret,
  };
}

/**
 * The gateway's environment.
 * @param {{ inherited: NodeJS.ProcessEnv, version: string | null, port: number, apiPort: number,
 *   mongoUri: string, mediaDir: string, secrets: import('./secrets').Secrets }} options
 */
function gatewayEnv({ inherited, version, port, apiPort, mongoUri, mediaDir, secrets }) {
  return {
    ...inherited,
    NODE_ENV: 'production',
    ...(version ? { SPACE_LAB_VERSION: version } : {}),
    // One process, no Redis (an in-memory cache and queue), no operator seeded,
    // no browser origin — apps/whatsapp reads all of it from this profile.
    DEPLOYMENT_PROFILE: 'offline',
    BIND_HOST: '127.0.0.1',
    WA_PORT: String(port),
    WA_MONGO_URI: mongoUri,
    JWT_SECRET: secrets.whatsappJwtSecret,
    STORAGE_UPLOAD_DIR: mediaDir,
    WA_PROVISION_API_KEY: secrets.whatsappApiKey,
    WA_PROVISION_WEBHOOK_URL: `http://127.0.0.1:${apiPort}/integrations/whatsapp/webhook`,
    WA_PROVISION_WEBHOOK_SECRET: secrets.whatsappWebhookSecret,
  };
}

class WhatsappGateway {
  /**
   * @param {{
   *   node: string, serverRoot: string, port: number,
   *   env: () => NodeJS.ProcessEnv,
   *   output: (text: string) => void,
   *   log: (line: string) => void,
   *   backoff: (attempt: number) => number,
   *   onDamaged: (reason: string, file: string | null) => void,
   * }} options
   *   `env` is built at each start, so a secret or a port read late is current;
   *   `output` takes what the gateway prints (its own log file).
   */
  constructor(options) {
    this.options = options;
    /** @type {import('node:child_process').ChildProcess | null} */
    this.child = null;
    /** What the licence last said. */
    this.allowed = false;
    this.restarts = 0;
    this.startedAt = 0;
    /** @type {NodeJS.Timeout | null} */
    this.restartTimer = null;
    this.absentLogged = false;
    /** A stop under way: a start waits for it, so two gateways never share the port. @type {Promise<void> | null} */
    this.stopping = null;
  }

  /** The release carries the gateway (bundles made before it do not). */
  available() {
    return fs.existsSync(whatsappEntry(this.options.serverRoot));
  }

  /** A gateway is serving (one being stopped is not). */
  get running() {
    return !!this.child && this.child.exitCode === null && this.child.signalCode === null;
  }

  /**
   * Brings the gateway in line with the licence: started when it is now
   * allowed and not running, stopped when it is no longer allowed.
   * @param {boolean} allowed
   */
  async sync(allowed) {
    const was = this.allowed;
    this.allowed = allowed;
    if (allowed && !was) this.options.log('whatsapp: the licence includes WhatsApp — starting the gateway');
    if (!allowed && was) this.options.log('whatsapp: the licence no longer includes WhatsApp — stopping the gateway');
    if (allowed && !this.child && !this.restartTimer) await this.start();
    else if (!allowed) await this.stop();
  }

  async start() {
    if (this.stopping) await this.stopping;
    if (!this.allowed || this.child) return;
    if (!this.available()) {
      if (!this.absentLogged) this.options.log('whatsapp: this release carries no gateway — WhatsApp stays unavailable');
      this.absentLogged = true;
      return;
    }
    const { node, serverRoot, port } = this.options;
    let said = '';
    const child = spawn(node, [whatsappEntry(serverRoot)], {
      cwd: serverRoot,
      env: this.options.env(),
      stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
      windowsHide: true,
    });
    this.child = child;
    this.startedAt = Date.now();
    child.stdout?.on('data', (chunk) => this.options.output(chunk.toString()));
    child.stderr?.on('data', (chunk) => {
      this.options.output(chunk.toString());
      said = (said + chunk.toString()).slice(-4000);
    });
    child.on('exit', (code, signal) => void this.onExit(child, code, signal, () => said));
    this.options.log(`whatsapp: started (pid ${child.pid}) on 127.0.0.1:${port}`);
    await waitForPort(port, 120_000, () => child.exitCode === null).catch((error) => {
      this.options.log(`whatsapp: not listening yet (${error.message})`);
    });
  }

  /**
   * @param {import('node:child_process').ChildProcess} child
   * @param {number | null} code
   * @param {NodeJS.Signals | null} signal
   * @param {() => string} said
   */
  async onExit(child, code, signal, said) {
    if (this.child !== child) return;
    this.child = null;
    if (!this.allowed) return;
    if (code === REFUSED_FILES) {
      // As for the API: its last line may still be in the pipe.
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
      this.allowed = false;
      this.options.onDamaged(refusal?.reason ?? 'refused-at-load', refusal?.file ?? null);
      return;
    }
    this.options.log(`whatsapp: exited (${code ?? signal}); restarting`);
    if (Date.now() - this.startedAt > STABLE_AFTER_MS) this.restarts = 0;
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      void this.start();
    }, this.options.backoff(this.restarts++));
  }

  /** Asks it to close (its WhatsApp sockets cleanly), then kills it if it will not. */
  async stop() {
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    if (this.stopping) return this.stopping;
    const child = this.child;
    if (!child || child.exitCode !== null) return;
    // No longer the serving gateway (its exit is not a crash to restart), but
    // still running until it has closed: `stopping` holds a start back till then.
    this.child = null;
    this.stopping = (async () => {
      const exited = new Promise((resolve) => child.once('exit', resolve));
      child.send?.('shutdown');
      const done = await Promise.race([exited.then(() => true), new Promise((resolve) => setTimeout(() => resolve(false), STOP_TIMEOUT_MS))]);
      if (!done) {
        this.options.log('whatsapp: did not stop in time — killing it');
        child.kill();
        await exited;
      }
      this.options.log('whatsapp: stopped');
    })();
    try {
      await this.stopping;
    } finally {
      this.stopping = null;
    }
  }

  /** For status.json: no secret. */
  status() {
    return { allowed: this.allowed, available: this.available(), running: this.running, pid: this.child?.pid ?? null, port: this.options.port, restarts: this.restarts };
  }
}

module.exports = { FEATURE, WhatsappGateway, whatsappAllowed, labApiWhatsappEnv, gatewayEnv };
