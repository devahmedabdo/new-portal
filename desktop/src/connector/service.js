// @ts-check
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');

const { GatewayClient, GatewayUnreachable } = require('./gateway-client');
const { Link } = require('./link');
const { createSession } = require('./protocols');
const { MessageQueue } = require('./queue');

/**
 * The connector: holds every analyser's line, queues what they send, and keeps
 * the lab API told.
 *
 * Every 30 seconds it sends a heartbeat — its version, its PC, the state of
 * each line — and the answer carries the configuration: which analysers this
 * connector holds and how each is reached. When that changes, the affected
 * lines are reopened; a mapping change needs nothing here at all, because
 * codes are matched on the server.
 *
 * Nothing waits on the server. The last configuration is cached on disk, so
 * the lines open even when the PC starts without internet; results go to the
 * queue first and to the server when it answers. A key that stopped working
 * (rotated, deleted) or a subscription that lapsed keeps the queue intact
 * until it is fixed — results are only ever dropped when the server refuses
 * that message itself.
 */

/**
 * @typedef {'not-configured' | 'starting' | 'online' | 'offline' | 'unauthorized' | 'unpaid' | 'stopped'} ServiceState
 * @typedef {{ at: string, line: string, level: 'info' | 'warn' | 'error' }} LogEntry
 * @typedef {{ instrument: any, link: Link }} LinkEntry
 */

const BATCH = 100;
/**
 * A batch's JSON, at most — under the lab API's 6 MB body limit with room to
 * spare, and under what a proxy in front of it may allow. One message always
 * goes, whatever its size: each is capped well below this by its reader.
 */
const BATCH_BYTES = 2 * 1024 * 1024;
/**
 * Past this many messages waiting, a new one goes WITHOUT its histograms. A
 * connector offline for days must keep every result; the pictures are what
 * would grow the queue file past what it can rewrite on every add.
 */
const KEEP_ATTACHMENTS_UNDER = 500;

class ConnectorService extends EventEmitter {
  /**
   * @param {object} options
   * @param {string} options.serverUrl the lab API, as the dashboard reaches it
   * @param {string} options.key the connector's key, `lck_…`
   * @param {string} options.dataDir where the queue, the cached config and the logs live
   * @param {string} [options.version]
   * @param {typeof fetch} [options.fetchImpl]
   * @param {Record<string, string>} [options.headers] sent with every request (a LAN client's device credential)
   * @param {(instrument: any, hooks: import('./link').LinkHooks) => Link} [options.createLink]
   * @param {number} [options.heartbeatMs]
   * @param {number} [options.retryMs]
   */
  constructor(options) {
    super();
    this.options = options;
    this.version = options.version ?? '0.0.0';
    this.dataDir = options.dataDir;
    this.client = new GatewayClient({ serverUrl: options.serverUrl, key: options.key, fetchImpl: options.fetchImpl, headers: options.headers });
    /** Where results go when nothing else is said: the laboratory's own API (its cached configuration is kept under it). */
    this.primaryUrl = this.client.serverUrl;
    /** `copy` while results and host queries go to the branch's copy (D37, `retarget`); null otherwise. */
    /** @type {string | null} */
    this.via = null;
    this.createLink = options.createLink ?? ((instrument, hooks) => new Link(instrument, hooks));
    this.heartbeatMs = options.heartbeatMs ?? 30_000;
    this.retryMs = options.retryMs ?? 15_000;

    this.queue = new MessageQueue(path.join(this.dataDir, 'queue.json'), (line) => this.log(line, 'warn'));

    /** @type {ServiceState} */
    this.state = 'stopped';
    this.error = '';
    /** @type {{ id: string, name: string } | null} */
    this.connector = null;
    /** @type {number | null} */
    this.revision = null;
    /** @type {Map<string, LinkEntry>} */
    this.links = new Map();
    /** @type {LogEntry[]} */
    this.recent = [];
    this.stats = { sent: 0, dropped: 0 };
    /** @type {string | null} */
    this.lastSyncAt = null;

    this.flushing = false;
    this.running = false;
    /** @type {NodeJS.Timeout | null} */
    this.heartbeatTimer = null;
    /** @type {NodeJS.Timeout | null} */
    this.flushTimer = null;
  }

  // ── lifecycle ─────────────────────────────────────────────────────────────

  start() {
    if (!this.client.serverUrl || !this.client.key) {
      this.setState('not-configured');
      return;
    }
    this.running = true;
    this.setState('starting');
    this.queue.load();
    if (this.queue.size) this.log(`${this.queue.size} message(s) waiting from before`);
    const cached = this.readCache();
    if (cached) {
      this.log('opening the analysers from the last known configuration');
      this.applyConfig(cached);
    }
    void this.sync();
  }

  stop() {
    this.running = false;
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.heartbeatTimer = null;
    this.flushTimer = null;
    for (const { link } of this.links.values()) link.stop();
    this.links.clear();
    this.setState('stopped');
  }

  /**
   * Sends to another server from now on — the branch's COPY while the lab
   * window shows it (D37), and the laboratory again once the window is back —
   * with the same key, the same queue and the same open lines: the analysers
   * see nothing change, and the host queries they make are answered by the
   * copy, which holds the visits registered while the internet was cut.
   *
   * @param {{ serverUrl: string, headers?: Record<string, string>, fetchImpl?: typeof fetch, via?: string | null }} target
   */
  retarget(target) {
    const via = target.via ?? null;
    if (target.serverUrl === this.client.serverUrl && via === this.via) return;
    this.client = new GatewayClient({ serverUrl: target.serverUrl, key: this.client.key, fetchImpl: target.fetchImpl, headers: target.headers });
    this.via = via;
    this.log(via === 'copy' ? `the internet is cut: results go to the branch’s copy (${target.serverUrl})` : `results go to the laboratory again (${target.serverUrl})`);
    this.changed();
    if (this.running) void this.sync();
  }

  // ── the server ────────────────────────────────────────────────────────────

  /** Heartbeat, configuration, then whatever is queued. Runs every 30 s. */
  async sync() {
    if (this.heartbeatTimer) clearTimeout(this.heartbeatTimer);
    this.heartbeatTimer = null;
    let next = this.heartbeatMs;
    try {
      const reply = await this.client.heartbeat(this.report());
      // Stopped while the server was answering: nothing more to do.
      if (!this.running) return;
      this.lastSyncAt = new Date().toISOString();
      if (reply.status >= 200 && reply.status < 300) {
        const config = reply.body?.config;
        if (config) {
          this.connector = config.connector ?? null;
          if (config.revision !== this.revision) {
            this.applyConfig(config);
            this.writeCache(config);
          }
        }
        this.setState('online');
        await this.flush();
      } else {
        next = this.retryMs;
        this.refused(reply.status, reply.message, reply.errors);
      }
    } catch (error) {
      if (!this.running) return;
      next = this.retryMs;
      if (error instanceof GatewayUnreachable) this.setState('offline', error.message);
      else {
        this.setState('offline', /** @type {Error} */ (error).message);
        this.log(`sync failed: ${/** @type {Error} */ (error).message}`, 'error');
      }
    }
    if (this.running) this.heartbeatTimer = setTimeout(() => void this.sync(), next);
  }

  /** @param {number} status @param {string} [message] @param {Record<string, unknown>} [errors] */
  refused(status, message, errors) {
    // A branch copy that follows the cloud again — or was replaced by another
    // PC's — takes nothing (D37); either is known only once the cloud answers
    // it, so results go back to the laboratory: whoever moved us there moves us back.
    if (status === 402 && (errors?.copy === 'following' || errors?.copy === 'removed')) {
      this.setState('offline', 'the branch’s copy takes nothing now: results go to the online laboratory again');
      this.emit('copy-following');
      return;
    }
    // A week without the cloud is the most a copy works on its own: results wait here, nothing is lost.
    if (status === 402 && errors?.copy === 'lease') {
      this.setState('offline', message || 'the branch’s copy has worked without the online laboratory for as long as it may; results wait here');
      return;
    }
    if (status === 401) this.setState('unauthorized', 'the server does not know this key — enter the current one');
    else if (status === 402 || status === 403) this.setState('unpaid', message || 'analyser connection is not part of this laboratory’s plan, or the subscription has lapsed');
    else this.setState('offline', `the server answered ${status}${message ? `: ${message}` : ''}`);
  }

  report() {
    return {
      version: this.version,
      hostname: os.hostname().slice(0, 120),
      platform: process.platform,
      instruments: [...this.links.values()].map(({ instrument, link }) => {
        /** @type {Record<string, unknown>} */
        const entry = { id: instrument.id, state: link.state };
        if (link.error) entry.error = link.error.slice(0, 500);
        if (link.lastMessageAt) entry.lastMessageAt = link.lastMessageAt;
        return entry;
      }),
    };
  }

  /**
   * Opens what the configuration lists and closes what it no longer does. An
   * analyser whose link settings are unchanged keeps its line open.
   * @param {any} config
   */
  applyConfig(config) {
    this.revision = config.revision ?? null;
    /** @type {Map<string, any>} */
    const wanted = new Map((config.instruments ?? []).filter((i) => i.isActive !== false).map((i) => [String(i.id), i]));

    for (const [id, entry] of this.links) {
      const next = wanted.get(id);
      if (!next || lineOf(next) !== lineOf(entry.instrument)) {
        entry.link.stop();
        this.links.delete(id);
        this.log(next ? `${entry.instrument.name}: settings changed — reopening` : `${entry.instrument.name}: no longer on this connector`);
      } else {
        entry.instrument = next; // a rename or a QC switch needs no reopen
      }
    }
    for (const [id, instrument] of wanted) {
      if (!this.links.has(id)) this.open(instrument);
    }
    this.changed();
  }

  /** @param {any} instrument */
  open(instrument) {
    /** @type {LinkEntry} */
    const entry = { instrument, link: /** @type {any} */ (null) };
    entry.link = this.createLink(instrument, {
      createSession: (write) =>
        createSession(entry.instrument, {
          write,
          onResults: (samples) => this.received(entry, samples),
          onQuery: (query) => this.query(entry, query),
          log: (line) => this.log(`${entry.instrument.name}: ${line}`, 'warn'),
        }),
      log: (line) => this.log(line),
    });
    entry.link.on('state', (state, error) => {
      if (state === 'error') this.log(`${entry.instrument.name}: ${error}`, 'error');
      this.changed();
    });
    this.links.set(String(instrument.id), entry);
    entry.link.start();
  }

  // ── what the analysers send ───────────────────────────────────────────────

  /**
   * Results go to the disk queue BEFORE the session acknowledges them.
   * @param {LinkEntry} entry
   * @param {{ kind: 'result' | 'qc', sampleId: string, records: object[], raw: string,
   *   attachments?: { code: string, name?: string, data: string }[] }[]} samples
   */
  received(entry, samples) {
    entry.link.touched();
    const keep = samples.filter((s) => s.kind !== 'qc' || entry.instrument.logQc !== false);
    if (!keep.length) return;
    const receivedAt = new Date().toISOString();
    const roomForPictures = this.queue.size < KEEP_ATTACHMENTS_UNDER;
    if (!roomForPictures && keep.some((s) => s.attachments?.length)) {
      this.log(`${entry.instrument.name}: ${this.queue.size} messages waiting — histograms are not kept until the queue empties; the results are`, 'warn');
    }
    this.queue.add(
      ...keep.map((s) => ({
        messageId: randomUUID(),
        instrument: String(entry.instrument.id),
        kind: s.kind,
        receivedAt,
        ...(s.sampleId ? { sampleId: s.sampleId.slice(0, 64) } : {}),
        raw: s.raw,
        records: s.records.slice(0, 500),
        ...(roomForPictures && s.attachments?.length ? { attachments: s.attachments } : {}),
      })),
    );
    for (const s of keep) {
      this.log(
        `${entry.instrument.name}: ${s.kind === 'qc' ? 'QC' : 'sample'} ${s.sampleId || '(no barcode)'} — ` +
          (s.records.length ? `${s.records.length} result(s) received` : 'no result could be read; sent as unread, raw text and all'),
      );
    }
    this.changed();
    this.scheduleFlush(0);
  }

  /**
   * A host query, asked of the server there and then. A failure rejects, and
   * the session answers the analyser "no orders" so it moves on.
   * @param {LinkEntry} entry @param {{ sampleIds: string[], raw: string }} query
   */
  async query(entry, query) {
    entry.link.touched();
    const sampleIds = query.sampleIds.map((id) => id.slice(0, 64)).slice(0, 50);
    const reply = await this.client.orders({ instrument: String(entry.instrument.id), sampleIds, messageId: randomUUID(), raw: query.raw });
    if (reply.status < 200 || reply.status >= 300) {
      this.refused(reply.status, reply.message, reply.errors);
      throw new Error(`the server answered ${reply.status}`);
    }
    const orders = reply.body?.orders ?? [];
    for (const order of orders) {
      this.log(`${entry.instrument.name}: asked about ${order.sampleId} — ${order.codes.length ? order.codes.join(', ') : 'nothing to run'}`);
    }
    return orders;
  }

  // ── the queue ─────────────────────────────────────────────────────────────

  /** @param {number} ms */
  scheduleFlush(ms) {
    if (this.flushTimer || this.state !== 'online') return;
    this.flushTimer = setTimeout(() => {
      this.flushTimer = null;
      void this.flush();
    }, ms);
  }

  async flush() {
    if (this.flushing || !this.queue.size || this.state !== 'online') return;
    this.flushing = true;
    try {
      while (this.queue.size && this.state === 'online') {
        if (!(await this.send(this.queue.peekBatch(BATCH, BATCH_BYTES)))) break;
      }
    } finally {
      this.flushing = false;
      this.changed();
    }
  }

  /**
   * Sends a batch; true to carry on with the next one.
   * @param {import('./queue').QueuedMessage[]} batch
   * @returns {Promise<boolean>}
   */
  async send(batch) {
    let reply;
    try {
      reply = await this.client.results(batch);
    } catch (error) {
      if (this.running) this.setState('offline', /** @type {Error} */ (error).message);
      return false;
    }
    if (!this.running) return false;

    if (reply.status >= 200 && reply.status < 300) {
      const answers = Array.isArray(reply.body?.messages) ? reply.body.messages : [];
      for (const answer of answers) this.answered(answer, batch);
      // Removed only once the server has answered them; an unanswered one stays.
      const done = answers.length ? answers.map((a) => a.messageId) : batch.map((m) => m.messageId);
      this.queue.remove(done);
      this.stats.sent += done.length;
      return true;
    }
    if ([401, 402, 403].includes(reply.status)) {
      this.refused(reply.status, reply.message, reply.errors);
      return false;
    }
    if (reply.status === 429 || reply.status >= 500) {
      this.log(`the server could not take results just now (${reply.status}); they wait in the queue`, 'warn');
      return false;
    }
    // Any other refusal is about a message, and one bad message spoils its
    // batch: send them one by one to find it, and drop only that one.
    if (batch.length > 1) {
      for (const message of batch) if (!(await this.send([message]))) return false;
      return true;
    }
    const [message] = batch;
    this.queue.remove([message.messageId]);
    this.stats.dropped++;
    this.log(`a result for ${message.sampleId || '(no barcode)'} was refused by the server and dropped: ${reply.status} ${reply.message ?? ''}`, 'error');
    return true;
  }

  /** @param {any} answer @param {import('./queue').QueuedMessage[]} batch */
  answered(answer, batch) {
    const message = batch.find((m) => m.messageId === answer.messageId);
    const name = this.links.get(String(message?.instrument))?.instrument.name ?? 'analyser';
    const level = ['applied', 'logged'].includes(answer.status) ? 'info' : 'warn';
    this.log(`${name}: ${message?.sampleId || '(no barcode)'} → ${answer.status}${answer.duplicate ? ' (already received)' : ''}`, level);
  }

  // ── what the settings window reads ───────────────────────────────────────

  status() {
    return {
      state: this.state,
      error: this.error,
      connector: this.connector,
      serverUrl: this.client.serverUrl,
      via: this.via,
      lastSyncAt: this.lastSyncAt,
      queue: this.queue.size,
      stats: { ...this.stats },
      instruments: [...this.links.values()].map(({ instrument, link }) => ({
        id: instrument.id,
        name: instrument.name,
        protocol: instrument.protocol,
        transport: instrument.transport,
        line: link.summary,
        state: link.state,
        error: link.error,
        lastMessageAt: link.lastMessageAt,
      })),
      recent: this.recent.slice(-200),
    };
  }

  /** @param {ServiceState} state @param {string} [error] */
  setState(state, error = '') {
    const changed = state !== this.state || error !== this.error;
    if (changed && state !== 'starting') {
      const words = { online: 'connected to the server', offline: 'cannot reach the server', unauthorized: 'the key was refused', unpaid: 'the server refused: plan or subscription', 'not-configured': 'no server or key set', stopped: 'stopped' };
      if (state !== this.state) this.log(`${words[state] ?? state}${error ? ` — ${error}` : ''}`, state === 'online' ? 'info' : 'warn');
    }
    this.state = state;
    this.error = error;
    if (changed) this.changed();
  }

  /** @param {string} line @param {'info' | 'warn' | 'error'} [level] */
  log(line, level = 'info') {
    /** @type {LogEntry} */
    const entry = { at: new Date().toISOString(), line, level };
    this.recent.push(entry);
    if (this.recent.length > 500) this.recent.splice(0, this.recent.length - 500);
    this.emit('log', entry);
    try {
      const dir = path.join(this.dataDir, 'logs');
      fs.mkdirSync(dir, { recursive: true });
      fs.appendFileSync(path.join(dir, `connector-${entry.at.slice(0, 10)}.log`), `${entry.at} ${level.toUpperCase()} ${line}\n`);
    } catch {
      // A log that cannot be written is not worth stopping the analysers for.
    }
  }

  changed() {
    this.emit('status');
  }

  // ── the cached configuration ──────────────────────────────────────────────

  get cacheFile() {
    return path.join(this.dataDir, 'config-cache.json');
  }

  /**
   * Only the cache of THIS server and key: another laboratory's analysers are
   * never opened. Kept under the laboratory's own address even while results
   * go to its branch copy — the same analysers — so a PC started without
   * internet still opens them.
   */
  readCache() {
    try {
      const cache = JSON.parse(fs.readFileSync(this.cacheFile, 'utf8'));
      if (cache.serverUrl === this.primaryUrl && cache.keyHint === this.client.key.slice(-6)) return cache.config;
    } catch {
      // No cache yet.
    }
    return null;
  }

  /** @param {any} config */
  writeCache(config) {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      fs.writeFileSync(this.cacheFile, JSON.stringify({ serverUrl: this.primaryUrl, keyHint: this.client.key.slice(-6), config }));
    } catch (error) {
      this.log(`the configuration could not be cached: ${/** @type {Error} */ (error).message}`, 'warn');
    }
  }
}

/** What reopening a line depends on: how it is reached and spoken to. @param {any} instrument */
function lineOf(instrument) {
  const { protocol, transport, serial, tcp, astm, hl7, encoding, configRevision } = instrument;
  return JSON.stringify({ protocol, transport, serial, tcp, astm, hl7, encoding, configRevision });
}

module.exports = { ConnectorService };
