// @ts-check
'use strict';

const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { EventEmitter } = require('node:events');

/**
 * The laboratory's MongoDB, run by the server as its own child:
 *
 *  - a single-node REPLICA SET, because the API uses transactions (a visit and
 *    its invoice are written together) and a standalone mongod refuses them;
 *  - on 127.0.0.1 only, on its own port, with its own data folder — it is
 *    never on the network, and never confused with another MongoDB on the PC;
 *  - with authentication on (the replica set's key file implies it): the API
 *    signs in as `lab`, which may use its own database and nothing else; the
 *    WhatsApp gateway as `whatsapp`, likewise its own; the server keeps `root`
 *    for setup, backups and shutdown.
 *
 * Users are created the first time through MongoDB's LOCALHOST EXCEPTION,
 * which allows exactly that — the first user, from this PC — and closes itself
 * once a user exists.
 */

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Resolves once something accepts connections on 127.0.0.1:`port`, or rejects after `timeoutMs`. */
async function waitForPort(port, timeoutMs, alive = () => true) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (!alive()) throw new Error('the process exited before it was ready');
    const open = await new Promise((resolve) => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => {
        socket.destroy();
        resolve(true);
      });
      socket.on('error', () => resolve(false));
    });
    if (open) return;
    await sleep(250);
  }
  throw new Error(`nothing answered on 127.0.0.1:${port} within ${timeoutMs / 1000}s`);
}

class ManagedMongo extends EventEmitter {
  /**
   * @param {{
   *   binary: string, dbPath: string, port: number, replSet: string, keyFile: string, logFile: string,
   *   driver: any, secrets: import('./secrets').Secrets, database: string, log: (line: string) => void,
   *   whatsappDatabase?: string,
   * }} options
   */
  constructor(options) {
    super();
    this.options = options;
    /** @type {import('node:child_process').ChildProcess | null} */
    this.child = null;
  }

  get pid() {
    return this.child?.pid ?? null;
  }

  get running() {
    return !!this.child && this.child.exitCode === null && this.child.signalCode === null;
  }

  /** The address the API signs in with. */
  appUri() {
    const { port, replSet, database, secrets } = this.options;
    return `mongodb://lab:${encodeURIComponent(secrets.mongoAppPassword)}@127.0.0.1:${port}/${database}?replicaSet=${replSet}&authSource=admin`;
  }

  /** The address the WhatsApp gateway signs in with: its own database, never the laboratory's. */
  whatsappUri() {
    const { port, replSet, secrets, whatsappDatabase = 'whatsapp' } = this.options;
    return `mongodb://whatsapp:${encodeURIComponent(secrets.whatsappDbPassword)}@127.0.0.1:${port}/${whatsappDatabase}?replicaSet=${replSet}&authSource=admin`;
  }

  /** The administrator's address: setup, backups, shutdown. */
  rootUri() {
    const { port, replSet, database, secrets } = this.options;
    return `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${port}/${database}?replicaSet=${replSet}&authSource=admin`;
  }

  async start() {
    const { binary, dbPath, port, replSet, keyFile, logFile, log } = this.options;
    fs.mkdirSync(dbPath, { recursive: true });
    fs.mkdirSync(path.dirname(logFile), { recursive: true });
    const args = ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--replSet', replSet, '--keyFile', keyFile, '--logpath', logFile, '--logappend'];
    log(`mongod: starting on 127.0.0.1:${port}`);
    const child = spawn(binary, args, { stdio: 'ignore', windowsHide: true });
    this.child = child;
    child.on('exit', (code, signal) => {
      if (this.child === child) this.child = null;
      this.emit('exit', code, signal);
    });
    await waitForPort(port, 60_000, () => child.exitCode === null);
  }

  /**
   * First run only: the replica set and the two users. Safe to call again —
   * it does nothing once the users exist.
   */
  async initialize() {
    const { driver, port, replSet, database, secrets, log } = this.options;
    const local = await driver.MongoClient.connect(`mongodb://127.0.0.1:${port}/?directConnection=true`);
    try {
      const admin = local.db('admin');
      const hello = await admin.command({ hello: 1 });
      if (!hello.setName) {
        try {
          await admin.command({ replSetInitiate: { _id: replSet, members: [{ _id: 0, host: `127.0.0.1:${port}` }] } });
          log(`mongod: replica set ${replSet} initiated`);
        } catch (error) {
          // Already initiated by an earlier, interrupted setup.
          if (!/already initialized/i.test(/** @type {Error} */ (error).message)) throw error;
        }
      }
      for (let i = 0; i < 120; i++) {
        if ((await admin.command({ hello: 1 })).isWritablePrimary) break;
        await sleep(500);
      }
      try {
        await admin.command({ createUser: 'root', pwd: secrets.mongoRootPassword, roles: [{ role: 'root', db: 'admin' }] });
        log('mongod: administrator created');
      } catch (error) {
        // The localhost exception is closed: the users exist already.
        if (!/requires authentication|already exists|not authorized/i.test(/** @type {Error} */ (error).message)) throw error;
      }
    } finally {
      await local.close();
    }

    const root = await driver.MongoClient.connect(this.rootUri());
    try {
      const admin = root.db('admin');
      const existing = await admin.command({ usersInfo: 'lab' });
      if (!existing.users.length) {
        await admin.command({ createUser: 'lab', pwd: secrets.mongoAppPassword, roles: [{ role: 'readWrite', db: database }] });
        log(`mongod: API user created (readWrite on ${database} only)`);
      }
    } finally {
      await root.close();
    }
  }

  /**
   * The API's database user may use the configured database — and only it.
   * Run at every start: after a restore is put into service (restore.js use)
   * the configuration names another database, and the user follows it.
   */
  async ensureAppAccess() {
    const { driver, database, log, secrets, whatsappDatabase = 'whatsapp' } = this.options;
    const root = await driver.MongoClient.connect(this.rootUri());
    try {
      const admin = root.db('admin');
      const [user] = (await admin.command({ usersInfo: 'lab' })).users;
      if (user) {
        const roles = user.roles ?? [];
        if (!(roles.length === 1 && roles[0].role === 'readWrite' && roles[0].db === database)) {
          await admin.command({ updateUser: 'lab', roles: [{ role: 'readWrite', db: database }] });
          log(`mongod: API user now uses ${database} (only)`);
        }
      }
      // The WhatsApp gateway's user, made the first time a version with the
      // gateway starts — whether or not the licence lets it run yet. Its
      // password follows the secrets file, so a user that exists is set to it.
      if (secrets.whatsappDbPassword) {
        const role = [{ role: 'readWrite', db: whatsappDatabase }];
        const [whatsapp] = (await admin.command({ usersInfo: 'whatsapp' })).users;
        if (!whatsapp) {
          await admin.command({ createUser: 'whatsapp', pwd: secrets.whatsappDbPassword, roles: role });
          log(`mongod: WhatsApp gateway user created (readWrite on ${whatsappDatabase} only)`);
        } else {
          await admin.command({ updateUser: 'whatsapp', pwd: secrets.whatsappDbPassword, roles: role });
        }
      }
    } finally {
      await root.close();
    }
  }

  /** Asks mongod to shut down cleanly; kills it only if it will not. */
  async stop(timeoutMs = 30_000) {
    const child = this.child;
    if (!child || !this.running) return;
    const exited = new Promise((resolve) => child.once('exit', resolve));
    try {
      const root = await this.options.driver.MongoClient.connect(this.rootUri(), { serverSelectionTimeoutMS: 5000 });
      await root.db('admin').command({ shutdown: 1 }).catch(() => undefined); // the connection drops as it goes
      await root.close().catch(() => undefined);
    } catch (error) {
      this.options.log(`mongod: clean shutdown not possible (${/** @type {Error} */ (error).message})`);
    }
    const done = await Promise.race([exited.then(() => true), sleep(timeoutMs).then(() => false)]);
    if (!done) {
      this.options.log('mongod: did not stop in time — killing it');
      child.kill();
      await exited;
    }
  }
}

module.exports = { ManagedMongo, waitForPort };
