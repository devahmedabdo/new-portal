// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

/**
 * The desktop app's own failures, sent to the platform's error reports
 * (`POST <platform>/telemetry/desktop-errors`, the portal's *Error reports*).
 *
 * What this covers is the SHELL: its main process (an exception nothing
 * caught, a promise nobody waited on) and the processes it starts (a window
 * that crashed or ran out of memory, the GPU process). The lab page in the
 * window reports its own errors to its API, and a laboratory's own server
 * ships its errors itself, so neither comes through here.
 *
 * Kept on disk first (`errors-queue.json` in `dir`), because the moment worth
 * reporting is often the moment the process dies, and a laboratory PC is often
 * offline: sent later, ten at a time, and removed only once the platform took
 * them. Nothing from a form or a patient is in an error the shell sees; the
 * Windows user's name in a path is taken out here, and the platform scrubs
 * every report again.
 */

/** The file the queue lives in, inside `dir`. */
const QUEUE_FILE = 'errors-queue.json';
/** At most this many wait on disk; the oldest go first. */
const MAX_QUEUED = 100;
/** One POST carries this many (the platform takes at most ten). */
const PER_REQUEST = 10;
/** The same failure again within this long is the same report. */
const SAME_MS = 10 * 60_000;
/** After a capture, sent this long later — errors that come together go together. */
const SOON_MS = 30_000;
const FIRST_MS = 60_000;
const EVERY_MS = 15 * 60_000;

/** Process ends that are not failures: closed normally, or ended by someone. */
const NOT_A_FAILURE = new Set(['clean-exit', 'killed']);

const PROFILES = new Set(['online', 'standalone', 'host', 'client', 'none']);

/**
 * The Windows account in a path (`C:\Users\Sara Ali\AppData\…`) is the
 * person's name — and may hold a space, so it runs to the next separator.
 * `~` is enough to read the stack by; the rest of the path stays.
 * @param {string} text
 */
function scrubPaths(text) {
  return text.replace(/[A-Za-z]:[\\/]+Users[\\/]+[^\\/\r\n'"]+/gi, '~').replace(/\/(home|Users)\/[^/\r\n'"]+/g, '~');
}

/**
 * @typedef {{ message: string, name?: string, stack?: string, where: string, at: string }} QueuedError
 * @typedef {{ version: string, profile?: string | null, laboratory?: string | null }} ReportContext
 * @typedef {(url: string, init: { method: string, headers: Record<string, string>, body: string }) => Promise<{ ok: boolean, status: number }>} FetchLike
 */

class ErrorReporter {
  /**
   * @param {{
   *   dir: string,
   *   fetchImpl: FetchLike,
   *   platform: string,
   *   context: () => ReportContext,
   *   now?: () => number,
   * }} options
   */
  constructor({ dir, fetchImpl, platform, context, now = Date.now }) {
    this.dir = dir;
    this.file = path.join(dir, QUEUE_FILE);
    this.fetchImpl = fetchImpl;
    this.endpoint = `${platform.replace(/\/+$/, '')}/telemetry/desktop-errors`;
    this.context = context;
    this.now = now;
    /** @type {Map<string, number>} */
    this.seen = new Map();
    /** @type {ReturnType<typeof setTimeout> | null} */
    this.soon = null;
    /** @type {ReturnType<typeof setInterval> | null} */
    this.every = null;
    this.started = false;
    this.sending = false;
  }

  /**
   * Keeps one failure, synchronously — it may be the last thing this process
   * does. Never throws: reporting an error must not be the next one.
   * @param {unknown} error
   * @param {string} where what failed: `main`, `main:rejection`, `renderer`, `gpu`…
   */
  capture(error, where) {
    try {
      const err = error instanceof Error ? error : null;
      const message = scrubPaths(String(err ? err.message : typeof error === 'string' ? error : safeJson(error)) || 'Unknown error').slice(0, 2000);
      const name = err?.name ? String(err.name).slice(0, 100) : undefined;
      const key = `${where}|${name}|${message}`;
      const now = this.now();
      const last = this.seen.get(key);
      if (last !== undefined && now - last < SAME_MS) return;
      this.seen.set(key, now);

      /** @type {QueuedError} */
      const entry = { message, where: where.slice(0, 300), at: new Date(now).toISOString() };
      if (name) entry.name = name;
      if (err?.stack) entry.stack = scrubPaths(String(err.stack)).slice(0, 20000);

      const queue = [...this.read(), entry].slice(-MAX_QUEUED);
      this.write(queue);
      if (this.started) this.sendSoon();
    } catch {
      // Nowhere to put it; the console still has it.
    }
  }

  /**
   * A window's or a helper's process ended badly. Electron's own words for
   * how (`crashed`, `oom`, `launch-failed`…) are the message, so every crash of
   * one kind is one report on the platform.
   * @param {string} where `renderer`, or the child's type (`GPU`, `Utility`…)
   * @param {{ reason: string, exitCode?: number, name?: string, serviceName?: string }} details
   */
  captureGone(where, details) {
    if (!details || NOT_A_FAILURE.has(details.reason)) return;
    const what = details.serviceName || details.name;
    this.capture(`Process gone: ${details.reason}${what ? ` (${what})` : ''}`, where);
  }

  /** Sends what waits, ten at a time; stops at the first refusal and keeps the rest. */
  async flush() {
    if (this.sending) return;
    this.sending = true;
    try {
      for (;;) {
        const queue = this.read();
        if (!queue.length) return;
        const batch = queue.slice(0, PER_REQUEST);
        const context = this.safeContext();
        /** @type {Record<string, unknown>} */
        const body = { version: String(context.version || 'unknown').slice(0, 40), errors: batch };
        const profile = context.profile ?? 'none';
        if (PROFILES.has(profile)) body.profile = profile;
        if (context.laboratory) body.laboratory = String(context.laboratory).slice(0, 60);

        let status = 0;
        try {
          const response = await this.fetchImpl(this.endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
          });
          status = response.status;
        } catch {
          return; // offline: they wait
        }
        // Taken (2xx), or refused as malformed (the platform's validation answers 422;
        // 400 too): either way never sent again — a report the platform cannot read
        // would otherwise block every one after it.
        const done = (status >= 200 && status < 300) || status === 400 || status === 422;
        if (!done) return;
        // Remove what was sent from what is on disk NOW: a capture may have added more meanwhile.
        const sent = new Set(batch.map((e) => `${e.at}|${e.where}|${e.message}`));
        this.write(this.read().filter((e) => !sent.has(`${e.at}|${e.where}|${e.message}`)));
      }
    } finally {
      this.sending = false;
    }
  }

  /** Starts sending: a minute after start, every fifteen, and soon after a new one. */
  start({ firstMs = FIRST_MS, everyMs = EVERY_MS } = {}) {
    if (this.started) return;
    this.started = true;
    this.soon = setTimeout(() => this.tick(), firstMs);
    this.soon.unref?.();
    this.every = setInterval(() => void this.flush(), everyMs);
    this.every.unref?.();
  }

  stop() {
    this.started = false;
    if (this.soon) clearTimeout(this.soon);
    if (this.every) clearInterval(this.every);
    this.soon = this.every = null;
  }

  /** @private */
  sendSoon() {
    if (this.soon) return;
    this.soon = setTimeout(() => this.tick(), SOON_MS);
    this.soon.unref?.();
  }

  /** @private */
  tick() {
    this.soon = null;
    void this.flush();
  }

  /** @private @returns {ReportContext} */
  safeContext() {
    try {
      return this.context();
    } catch {
      return { version: 'unknown' };
    }
  }

  /** @private @returns {QueuedError[]} */
  read() {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return Array.isArray(parsed) ? parsed.filter((e) => e && typeof e.message === 'string') : [];
    } catch {
      return [];
    }
  }

  /** @private @param {QueuedError[]} queue */
  write(queue) {
    fs.mkdirSync(this.dir, { recursive: true });
    const temp = `${this.file}.${process.pid}.tmp`;
    fs.writeFileSync(temp, JSON.stringify(queue));
    fs.renameSync(temp, this.file);
  }
}

/** @param {unknown} value */
function safeJson(value) {
  try {
    return JSON.stringify(value)?.slice(0, 500) ?? String(value);
  } catch {
    return String(value);
  }
}

/**
 * Connects the reporter to the shell's process and the processes it starts.
 *
 * An uncaught exception is watched with `uncaughtExceptionMonitor`, which
 * changes nothing about what happens next: Electron shows its dialog exactly
 * as before (a listener on `uncaughtException` itself would silently replace
 * that). A promise nobody waited on is recorded and written to the console,
 * which is what Electron did with it already.
 *
 * @param {ErrorReporter} reporter
 * @param {{ app: { on(event: string, listener: (...args: any[]) => void): unknown }, processRef?: NodeJS.Process }} options
 */
function watchProcess(reporter, { app, processRef = process }) {
  processRef.on('uncaughtExceptionMonitor', (error) => reporter.capture(error, 'main'));
  processRef.on('unhandledRejection', (reason) => {
    console.error('Unhandled promise rejection:', reason);
    reporter.capture(reason, 'main:rejection');
  });
  app.on('render-process-gone', (_event, _contents, details) => reporter.captureGone('renderer', details));
  app.on('child-process-gone', (_event, details) => reporter.captureGone(String(details?.type || 'child'), details));
}

module.exports = { ErrorReporter, watchProcess, scrubPaths, QUEUE_FILE };
