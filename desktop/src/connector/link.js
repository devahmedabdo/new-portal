// @ts-check
'use strict';

const net = require('node:net');
const { EventEmitter } = require('node:events');

/**
 * The line to one analyser — a TCP socket or a serial port — and the protocol
 * conversation on it.
 *
 *   tcp, role `server`: the connector listens and the analyser connects to it
 *   tcp, role `client`: the connector connects to the analyser's address
 *   serial: the connector opens the COM port
 *
 * A dropped line is reopened on its own, a little later each time, and the
 * conversation starts afresh. `state` is what the heartbeat reports, and what
 * the analysers screen shows as online.
 */

/**
 * @typedef {'unknown' | 'connected' | 'listening' | 'disconnected' | 'error'} LinkState
 * @typedef {{ receive(chunk: Buffer): void, reset(): void, dispose(): void }} Session
 * @typedef {object} LinkHooks
 * @property {(write: (bytes: Buffer) => void) => Session} createSession
 * @property {(line: string) => void} log
 */

const RETRY_MIN = 2_000;
const RETRY_MAX = 30_000;

class Link extends EventEmitter {
  /**
   * @param {any} instrument the analyser as the server configures it
   * @param {LinkHooks} hooks
   */
  constructor(instrument, hooks) {
    super();
    this.instrument = instrument;
    this.hooks = hooks;
    /** @type {LinkState} */
    this.state = 'unknown';
    this.error = '';
    /** @type {string | null} */
    this.lastMessageAt = null;
    this.stopped = false;
    this.retryMs = RETRY_MIN;
    /** @type {NodeJS.Timeout | null} */
    this.retryTimer = null;

    /** @type {net.Server | null} */
    this.server = null;
    /** @type {net.Socket | null} */
    this.socket = null;
    /** @type {any} */
    this.port = null;
    /** @type {Session | null} */
    this.session = null;
  }

  get summary() {
    const i = this.instrument;
    if (i.transport === 'serial') return `${i.serial?.port || '—'} @ ${i.serial?.baudRate ?? 9600}`;
    return i.tcp?.role === 'client' ? `→ ${i.tcp?.host || '—'}:${i.tcp?.port || '—'}` : `:${i.tcp?.port || '—'} ←`;
  }

  start() {
    this.stopped = false;
    if (this.instrument.transport === 'serial') this.openSerial();
    else if (this.instrument.tcp?.role === 'client') this.connectTcp();
    else this.listenTcp();
  }

  stop() {
    this.stopped = true;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.session?.dispose();
    this.session = null;
    this.socket?.destroy();
    this.socket = null;
    this.server?.close();
    this.server = null;
    if (this.port?.isOpen) this.port.close(() => undefined);
    this.port = null;
    this.setState('disconnected');
  }

  /** The analyser sent something the protocol made sense of. */
  touched() {
    this.lastMessageAt = new Date().toISOString();
  }

  /** @param {LinkState} state @param {string} [error] */
  setState(state, error = '') {
    const changed = state !== this.state || error !== this.error;
    this.state = state;
    this.error = error;
    if (changed) this.emit('state', state, error);
  }

  // ── TCP, the connector listening ──────────────────────────────────────────

  listenTcp() {
    const port = Number(this.instrument.tcp?.port);
    if (!port) {
      this.setState('error', 'no port set');
      return;
    }
    const server = net.createServer((socket) => {
      // One analyser per port: a new connection replaces a stale one.
      if (this.socket) {
        this.hooks.log(`${this.instrument.name}: a new connection replaced the previous one`);
        this.socket.destroy();
      }
      this.attachSocket(socket);
    });
    server.on('error', (error) => {
      const code = /** @type {any} */ (error).code;
      this.setState('error', code === 'EADDRINUSE' ? `port ${port} is already in use on this PC` : error.message);
      server.close();
      this.server = null;
      this.retry(() => this.listenTcp());
    });
    server.listen(port, '0.0.0.0', () => {
      this.retryMs = RETRY_MIN;
      this.hooks.log(`${this.instrument.name}: listening on port ${port}`);
      this.setState('listening');
    });
    this.server = server;
  }

  // ── TCP, the connector calling the analyser ──────────────────────────────

  connectTcp() {
    const host = this.instrument.tcp?.host;
    const port = Number(this.instrument.tcp?.port);
    if (!host || !port) {
      this.setState('error', 'no address set');
      return;
    }
    const socket = net.connect({ host, port });
    socket.once('connect', () => {
      this.retryMs = RETRY_MIN;
      this.hooks.log(`${this.instrument.name}: connected to ${host}:${port}`);
    });
    socket.on('error', (error) => this.setState('error', error.message));
    this.attachSocket(socket, () => this.retry(() => this.connectTcp()));
  }

  /** @param {net.Socket} socket @param {() => void} [onClose] */
  attachSocket(socket, onClose) {
    this.socket = socket;
    socket.setKeepAlive(true, 30_000);
    socket.setNoDelay(true);
    // EVERY socket has an 'error' listener, for its whole life. Without one, an
    // analyser that hangs up the moment it has sent (a Finecare sending its
    // history: connect, send, reset) made ECONNRESET / ECONNABORTED an uncaught
    // exception in the main process — and Electron's modal error box froze the
    // connector, queue and heartbeat, until somebody clicked OK. 'close' follows.
    socket.on('error', (error) => {
      const code = /** @type {any} */ (error).code;
      this.hooks.log(`${this.instrument.name}: the connection ended (${code || error.message})`);
    });
    const session = this.hooks.createSession((bytes) => {
      // The analyser may have hung up already: a reply to it is dropped, never thrown.
      if (socket.destroyed || !socket.writable) return;
      try {
        socket.write(bytes);
      } catch (error) {
        this.hooks.log(`${this.instrument.name}: could not reply (${/** @type {Error} */ (error).message})`);
      }
    });
    this.session = session;
    const ready = () => this.setState('connected');
    if (socket.readyState === 'open') ready();
    else socket.once('connect', ready);
    socket.on('data', (chunk) => this.receive(session, chunk));
    socket.on('close', () => {
      session.dispose();
      if (this.socket === socket) {
        this.socket = null;
        this.session = null;
        if (!this.stopped) this.setState(this.server ? 'listening' : 'disconnected', this.server ? '' : this.error);
      }
      if (!this.stopped) onClose?.();
    });
  }

  /**
   * What the analyser sent, to its session. A message the session chokes on is
   * logged and dropped: whatever an analyser sends, it must never become an
   * uncaught exception in the main process, whose error box stops everything.
   * @param {{ receive(chunk: Buffer): void }} session @param {Buffer} chunk
   */
  receive(session, chunk) {
    try {
      session.receive(chunk);
    } catch (error) {
      this.hooks.log(`${this.instrument.name}: could not read what it sent (${/** @type {Error} */ (error).message})`);
    }
  }

  // ── serial ────────────────────────────────────────────────────────────────

  openSerial() {
    const serial = this.instrument.serial ?? {};
    if (!serial.port) {
      this.setState('error', 'no COM port set');
      return;
    }
    let SerialPort;
    try {
      ({ SerialPort } = require('serialport'));
    } catch {
      this.setState('error', 'serial support is not installed in this build');
      return;
    }
    const port = new SerialPort({
      path: serial.port,
      baudRate: Number(serial.baudRate ?? 9600),
      dataBits: Number(serial.dataBits ?? 8),
      parity: serial.parity ?? 'none',
      stopBits: Number(serial.stopBits ?? 1),
      rtscts: serial.flowControl === 'rtscts',
      xon: serial.flowControl === 'xonxoff',
      xoff: serial.flowControl === 'xonxoff',
      autoOpen: false,
    });
    this.port = port;
    port.open((/** @type {Error | null} */ error) => {
      if (error) {
        this.setState('error', error.message);
        this.port = null;
        this.retry(() => this.openSerial());
        return;
      }
      this.retryMs = RETRY_MIN;
      this.hooks.log(`${this.instrument.name}: ${serial.port} open`);
      const session = this.hooks.createSession((bytes) => {
        if (port.isOpen) port.write(bytes);
      });
      this.session = session;
      this.setState('connected');
      port.on('data', (/** @type {Buffer} */ chunk) => this.receive(session, chunk));
      port.on('close', () => {
        session.dispose();
        this.session = null;
        this.port = null;
        if (!this.stopped) {
          this.setState('disconnected', 'the port closed');
          this.retry(() => this.openSerial());
        }
      });
      port.on('error', (/** @type {Error} */ e) => this.setState('error', e.message));
    });
  }

  /** @param {() => void} again */
  retry(again) {
    if (this.stopped) return;
    if (this.retryTimer) clearTimeout(this.retryTimer);
    this.retryTimer = setTimeout(() => {
      this.retryTimer = null;
      if (!this.stopped) again();
    }, this.retryMs);
    this.retryMs = Math.min(this.retryMs * 2, RETRY_MAX);
  }
}

/** The serial ports this PC has, for the settings screen. */
async function listSerialPorts() {
  try {
    const { SerialPort } = require('serialport');
    const ports = await SerialPort.list();
    return ports.map((/** @type {any} */ p) => ({ path: p.path, name: p.friendlyName || p.manufacturer || '' }));
  } catch {
    return [];
  }
}

module.exports = { Link, listSerialPorts };
