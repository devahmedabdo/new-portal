// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { generateKeyPairSync, randomBytes } = require('node:crypto');
const { spawnSync } = require('node:child_process');

/**
 * The offline server's secrets, generated on the PC at setup and never
 * shipped, typed or shown:
 *
 *   jwtSecret          signs the laboratory's sign-in tokens
 *   mongoRootPassword  MongoDB's administrator (setup, backups, shutdown)
 *   mongoAppPassword   what the API signs into MongoDB with — its own
 *                      database, nothing else
 *
 * and, for the WhatsApp gateway (whatsapp.js) — added to an existing file the
 * first time a version that has the gateway starts:
 *
 *   whatsappDbPassword     the gateway's MongoDB user — its own database only
 *   whatsappJwtSecret      the gateway's token secret (never the laboratory's:
 *                          a lab token must mean nothing to the gateway)
 *   whatsappApiKey         the lab API's key to the gateway (`wak_…`)
 *   whatsappWebhookSecret  signs the gateway's delivery receipts to the lab API
 *
 * plus MongoDB's replica-set key file. Both files are readable only by the
 * account the server runs as, SYSTEM and Administrators (icacls), so another
 * user of the PC cannot read the database by going round the API.
 *
 * @typedef {{
 *   jwtSecret: string, mongoRootPassword: string, mongoAppPassword: string,
 *   whatsappDbPassword: string, whatsappJwtSecret: string, whatsappApiKey: string, whatsappWebhookSecret: string,
 * }} Secrets
 */

const token = (bytes) => randomBytes(bytes).toString('base64url');

/**
 * Secrets a later version added. Generated into an existing file when missing —
 * never the first three: one of those missing is a damaged file, and a new
 * database password would lock the server out of its own data.
 * @type {Record<string, () => string>}
 */
const ADDED_LATER = {
  whatsappDbPassword: () => token(32),
  whatsappJwtSecret: () => token(48),
  // The gateway's own key format (apps/whatsapp, WaApiKey): `wak_<12 hex>_<secret>`.
  whatsappApiKey: () => `wak_${randomBytes(6).toString('hex')}_${token(32)}`,
  whatsappWebhookSecret: () => token(32),
};

/**
 * Restricts `file` to its owner's account, SYSTEM, Administrators — and
 * LocalService (S-1-5-19), the account the Windows service runs the server as
 * (winsw/SpaceLabServer.xml). Inheritance is cut here, so the service's grant on
 * the data folder (install.js) does not reach these: without its own entry the
 * service could not read its secrets and would not start. Windows only;
 * elsewhere the mode is 0600. Best effort: returns what went wrong.
 *
 * @param {string} file
 * @returns {string} '' on success
 */
function restrict(file) {
  if (process.platform !== 'win32') {
    fs.chmodSync(file, 0o600);
    return '';
  }
  const account = process.env.USERDOMAIN && process.env.USERNAME ? `${process.env.USERDOMAIN}\\${process.env.USERNAME}` : process.env.USERNAME ?? '';
  // A folder passes the same rights to everything later created inside it.
  const folder = fs.statSync(file).isDirectory();
  const rights = folder ? '(OI)(CI)F' : 'F';
  // The service reads its secrets and writes new ones (the gateway's key, the paired PCs); it never changes their permissions.
  const service = folder ? '(OI)(CI)M' : 'M';
  const result = spawnSync(
    'icacls',
    [
      file,
      '/inheritance:r',
      '/grant:r',
      `*S-1-5-18:${rights}`,
      '/grant:r',
      `*S-1-5-32-544:${rights}`,
      '/grant:r',
      `*S-1-5-19:${service}`,
      ...(account ? ['/grant:r', `${account}:${rights}`] : []),
    ],
    { encoding: 'utf8', windowsHide: true },
  );
  return result.status === 0 ? '' : (result.stderr || result.stdout || `icacls exited ${result.status}`).trim();
}

/**
 * The secrets, made on first use. Never regenerated: a new JWT secret would
 * sign everyone out, and new database passwords would lock the server out of
 * its own database.
 *
 * @param {string} file
 * @param {(line: string) => void} [log]
 * @returns {Secrets}
 */
function ensureSecrets(file, log = () => undefined) {
  if (fs.existsSync(file)) {
    const stored = JSON.parse(fs.readFileSync(file, 'utf8'));
    const missing = Object.keys(ADDED_LATER).filter((name) => typeof stored[name] !== 'string' || !stored[name]);
    if (!missing.length) return stored;
    const secrets = { ...stored };
    for (const name of missing) secrets[name] = ADDED_LATER[name]();
    // Whole or not at all, beside it: the new file takes the secrets folder's
    // restricted permissions (inherited), which the service — able to write
    // there but not to change permissions — could not set itself.
    const temporary = `${file}.tmp`;
    fs.writeFileSync(temporary, JSON.stringify(secrets, null, 2));
    fs.renameSync(temporary, file);
    log(`secrets: added ${missing.join(', ')}`);
    return secrets;
  }
  const dir = path.dirname(file);
  const fresh = !fs.existsSync(dir);
  fs.mkdirSync(dir, { recursive: true });
  if (fresh) {
    const problem = restrict(dir);
    if (problem) log(`secrets: could not restrict ${dir}: ${problem}`);
  }
  const later = Object.fromEntries(Object.entries(ADDED_LATER).map(([name, make]) => [name, make()]));
  /** @type {Secrets} */
  const secrets = { jwtSecret: token(48), mongoRootPassword: token(32), mongoAppPassword: token(32), .../** @type {any} */ (later) };
  fs.writeFileSync(file, JSON.stringify(secrets, null, 2), { flag: 'wx' });
  const problem = restrict(file);
  if (problem) log(`secrets: could not restrict ${file}: ${problem}`);
  return secrets;
}

/**
 * MongoDB's key file for the replica set: base64 text, 6–1024 characters.
 * @param {string} file
 * @param {(line: string) => void} [log]
 */
function ensureKeyFile(file, log = () => undefined) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, randomBytes(756).toString('base64'), { flag: 'wx' });
  const problem = restrict(file);
  if (problem) log(`secrets: could not restrict ${file}: ${problem}`);
}

/**
 * This installation's Ed25519 key. A licence is bound to its fingerprint, and
 * the activation request is signed with it — so a licence issued for this
 * server cannot be used on another. Made once; never regenerated (that would
 * orphan the licence).
 *
 * @param {string} file
 * @param {(line: string) => void} [log]
 */
function ensureInstallationKey(file, log = () => undefined) {
  if (fs.existsSync(file)) return;
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, generateKeyPairSync('ed25519').privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx' });
  const problem = restrict(file);
  if (problem) log(`secrets: could not restrict ${file}: ${problem}`);
}

module.exports = { ensureSecrets, ensureKeyFile, ensureInstallationKey, restrict };
