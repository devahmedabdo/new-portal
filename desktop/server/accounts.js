// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');

const { accountsEntry, loadServerConfig, paths } = require('./config');

/**
 * The laboratory's administrator accounts, from the server PC — elevated:
 *
 *   node accounts.js list-admins                       [--data-dir=…] [--out=<file>]
 *   node accounts.js reset-password --username=<name>  [--data-dir=…] [--out=<file>]
 *   node accounts.js add-admin      --username=<name>  [--name=<full name>] [--data-dir=…] [--out=<file>]
 *
 * The way back in for a laboratory whose administrators cannot sign in: the
 * platform holds none of an offline laboratory's users, so nobody else can
 * reset them. Administrator rights on the PC that holds the laboratory are the
 * proof — this reads the server's secrets to reach MongoDB as root, and only
 * Administrators and the service may read them (secrets.js).
 *
 * A reset and a new account get a TEMPORARY password made here and shown once,
 * never one typed into a window that is not elevated and handed across: the
 * person signs in with it and changes it. The API's own command
 * (offline/accounts.js) does the work — it ends the account's sessions and
 * writes the laboratory's audit log.
 *
 * Needs the server running (its MongoDB). Prints, and writes to `--out`, one
 * JSON object.
 */

const DEFAULT_DATA = path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');
/** No 0/o, 1/l/i: read off a screen and typed on another PC. */
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

function flags(/** @type {string[]} */ argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('='));
  }
  return values;
}

/** Twelve characters in three groups (about 59 bits): `k7mq-2xpa-v9dn`. */
function temporaryPassword() {
  const group = () => Array.from({ length: 4 }, () => ALPHABET[crypto.randomInt(ALPHABET.length)]).join('');
  return `${group()}-${group()}-${group()}`;
}

/**
 * A username as it may reach the elevated command line: the laboratory allows
 * any of 3 characters or more, so only what would break the line is refused.
 */
function checkUsername(/** @type {string | undefined} */ username) {
  const name = (username ?? '').trim();
  if (name.length < 3 || name.length > 100 || /["\p{Cc}]/u.test(name)) throw new Error('Missing or unusable --username=<name>.');
  return name;
}

/** Whether something answers on this PC's port — the server's MongoDB, when the service runs. */
function portOpen(/** @type {number} */ port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: '127.0.0.1', port, timeout: 1500 });
    socket.once('connect', () => {
      socket.destroy();
      resolve(true);
    });
    socket.once('error', () => resolve(false));
    socket.once('timeout', () => {
      socket.destroy();
      resolve(false);
    });
  });
}

/**
 * Runs the API's own command against the laboratory's database, the password
 * in the environment (any user of the PC can read a process's arguments).
 *
 * @param {import('./config').ServerConfig} config
 * @param {string} dataDir
 * @param {string[]} args
 * @param {string} [password]
 */
function runApiCommand(config, dataDir, args, password = '') {
  const secrets = JSON.parse(fs.readFileSync(paths(dataDir).secretsFile, 'utf8'));
  const uri = `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${config.mongod.port}/${config.database}?replicaSet=${config.mongod.replSet}&authSource=admin`;
  return new Promise((resolve, reject) => {
    const child = spawn(config.node, [accountsEntry(config.serverRoot), ...args], {
      cwd: config.serverRoot,
      // Everything the API's command needs, said here: an installed server has no .env.
      env: { ...process.env, DEPLOYMENT_PROFILE: 'offline', NODE_ENV: 'production', JWT_SECRET: secrets.jwtSecret, MONGO_URI: uri, OFFLINE_NEW_PASSWORD: password, WA_GATEWAY_URL: '' },
      windowsHide: true,
    });
    let out = '';
    let err = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (err += chunk));
    child.on('error', reject);
    child.on('exit', (code) => {
      const last = (/** @type {string} */ text) => text.trim().split(/\r?\n/).pop() ?? '';
      if (code === 0) {
        try {
          return resolve(JSON.parse(last(out)));
        } catch {
          return reject(new Error(`Unexpected answer: ${last(out)}`));
        }
      }
      let message = last(err) || last(out) || `exit ${code}`;
      try {
        message = JSON.parse(message).error ?? message;
      } catch {
        // not JSON: the line as it is
      }
      reject(new Error(message));
    });
  });
}

/** @param {string[]} argv */
async function accounts(argv) {
  const [command, ...rest] = argv;
  const values = flags(rest);
  if (!['list-admins', 'reset-password', 'add-admin'].includes(command)) {
    throw new Error('Usage: accounts.js list-admins | reset-password --username=<name> | add-admin --username=<name> [--name=<full name>]');
  }
  const username = command === 'list-admins' ? '' : checkUsername(values.get('username'));
  const dataDir = path.resolve(values.get('data-dir') || DEFAULT_DATA);
  const config = loadServerConfig(dataDir);
  if (!(await portOpen(config.mongod.port))) throw new Error('The laboratory server is not running: start the service ("Space Lab Server") first.');

  switch (command) {
    case 'list-admins':
      return { administrators: await runApiCommand(config, dataDir, ['list-admins']) };
    case 'reset-password': {
      const password = temporaryPassword();
      const done = await runApiCommand(config, dataDir, ['reset-password', `--username=${username}`], password);
      return { ...done, password, temporary: true };
    }
    default: {
      const password = temporaryPassword();
      const name = values.get('name')?.trim();
      const done = await runApiCommand(config, dataDir, ['add-admin', `--username=${username}`, ...(name ? [`--name=${name}`] : [])], password);
      return { ...done, password, temporary: true };
    }
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const out = flags(argv).get('out');
  const write = (/** @type {object} */ result) => {
    if (out) fs.writeFileSync(out, JSON.stringify(result));
    // The temporary password goes to --out only: a console can be logged or watched.
    console.log(JSON.stringify(out && 'password' in result ? { ...result, password: '(in --out)' } : result));
  };
  accounts(argv).then(write, (error) => {
    write({ error: /** @type {Error} */ (error).message });
    process.exitCode = 1;
  });
}

module.exports = { accounts, temporaryPassword, checkUsername };
