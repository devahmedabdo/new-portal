// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { loadServerConfig, paths, validateServerConfig, writeServerConfig } = require('./config');
const { isCopy } = require('./copy');
const { readableFingerprint, spkiFingerprint } = require('./cert');
const { PairingStore } = require('./pairing');
const { BACKUP_COMMANDS, backupAdmin } = require('./backup-admin');
const { serverQr } = require('./qr-path');
const { defaultDataDir } = require('./data-location');

/**
 * The LAN host's administration: pairing codes and paired PCs — and making a
 * server installed for one PC the laboratory's network server.
 *
 *   node admin.js pair    [--label=<who it is for>] [--data-dir=…] [--out=<file>]
 *   node admin.js devices [--data-dir=…] [--out=<file>]
 *   node admin.js revoke  --device=<id> [--data-dir=…] [--out=<file>]
 *   node admin.js lan     [--data-dir=…] [--out=<file>]   (tests: --lab-root=… --no-firewall --no-service)
 *   node admin.js backup-settings | backup-now | backup-drive-link | backup-drive-unlink   (D34, backup-admin.js)
 *   node admin.js link-on | link-off | link-pair [--label=…] | link-devices | link-revoke --device=<id>   (Space Link, D38)
 *
 * It reads and writes the server's `secrets\pairing` folder, which only
 * Administrators and the service may touch — so it needs administrator rights,
 * and so does pairing a PC: letting a computer onto the laboratory's server is
 * an administrator's decision. The desktop app runs it elevated (Windows asks)
 * and reads the answer from `--out`.
 *
 * Prints, and writes to `--out`, one JSON object.
 */

function flags(argv) {
  /** @type {Map<string, string>} */
  const values = new Map();
  for (const arg of argv) {
    const [flag, ...rest] = arg.replace(/^--/, '').split('=');
    values.set(flag, rest.join('='));
  }
  return values;
}

/** Space Link's commands (D38): any server, LAN host or not. */
const LINK_COMMANDS = ['link-on', 'link-off', 'link-pair', 'link-devices', 'link-revoke'];

/**
 * Space Link: switched on or off (server.json `link.enabled` — the running
 * server takes it within a health check, no restart), a one-time code for a
 * phone, the devices linked, one removed. Elevated like pairing: letting a
 * device reach the laboratory from outside is an administrator's decision, and
 * the codes and devices live in `secretslink-devices`.
 *
 * @param {string} command
 * @param {{ dataDir: string, values: Map<string, string>, audit?: (action: 'revoked', details: Record<string, unknown>) => Promise<void> }} input
 */
async function linkAdmin(command, { dataDir, values, audit }) {
  const config = loadServerConfig(dataDir);
  const where = paths(dataDir);
  const devices = new PairingStore(where.linkDevices);
  switch (command) {
    case 'link-on':
    case 'link-off': {
      config.link = { ...config.link, enabled: command === 'link-on' };
      const problems = validateServerConfig(config);
      if (problems.length) throw new Error(`The configuration cannot be used: ${problems.join('; ')}`);
      writeServerConfig(dataDir, config);
      return { enabled: config.link.enabled };
    }
    case 'link-pair': {
      if (!config.link.enabled) throw Object.assign(new Error('Space Link is switched off on this server: switch it on first.'), { reason: 'link-off' });
      let address = null;
      try {
        // Where the phone goes, as the running server last wrote it (from its licence).
        const written = JSON.parse(fs.readFileSync(where.status, 'utf8')).link?.address;
        address = typeof written === 'string' && written.startsWith('https://') ? written : null;
      } catch {
        // No status yet: the code still works; the app knows the address.
      }
      const { code, expiresAt } = devices.issueCode(values.get('label') ?? '');
      // Scanned, it opens the link page with the code filled in: one tap on the phone.
      const url = address ? `${address}/link/pair?code=${encodeURIComponent(code)}` : null;
      return { code, expiresAt, address, url, qr: url ? serverQr(config.serverRoot, url) : null };
    }
    case 'link-devices':
      return { devices: devices.devices().map(({ tokenHash: _hidden, ...device }) => device) };
    case 'link-revoke': {
      const id = values.get('device') ?? '';
      if (!devices.revoke(id)) throw new Error(`No linked device with the id ${id}.`);
      await audit?.('revoked', { deviceId: id });
      return { revoked: id };
    }
    default:
      throw new Error(`Usage: admin.js ${LINK_COMMANDS.join(' | ')}`);
  }
}

/** How long `lan` waits for the restarted server to report its gateway. */
const LAN_WAIT_MS = 120_000;

/**
 * Makes a server installed for ONE PC the laboratory's network server — what
 * `setup --lan` does at installation, for a laboratory that adds a second PC
 * later. Until now there was no way to: setup.js starts its own MongoDB on the
 * running server's data and wants the owner's password and the recovery
 * passphrase, so a laboratory that grew had to remove and reinstall its server.
 *
 * It changes nothing but the gateway: switched on, on its port (8443 unless
 * server.json says otherwise), serving the installed version's lab build
 * through `current`; that port let in by Windows Firewall on PRIVATE networks;
 * the service restarted, so the supervisor starts the gateway with a
 * certificate for this PC's addresses. No password, no database, no data.
 *
 * Only under a licence for the network (`offline-host`, or a branch server's
 * `offline-branch` (D40) — the PCs of its place pair with it — usable): under a
 * one-PC licence the gateway would let no PC pair (supervisor `maxDevices`),
 * so it is refused here with the reason, before anything changes.
 *
 * @param {{ dataDir: string, values: Map<string, string>, waitMs?: number }} input
 */
async function serveNetwork({ dataDir, values, waitMs = LAN_WAIT_MS }) {
  const config = loadServerConfig(dataDir);
  const where = paths(dataDir);
  if (config.gateway.enabled) {
    // Already a host: the firewall rule is laid down again — the repair for one bound to the
    // program's path through `current`, which Windows never matched (setup.js firewallRuleArgs).
    const firewall = values.has('no-firewall') ? 'skipped' : require('./setup').allowThroughFirewall(config);
    return { enabled: true, already: true, port: config.gateway.port, firewall };
  }

  let status = null;
  try {
    status = JSON.parse(fs.readFileSync(where.status, 'utf8'));
  } catch {
    // Not running, or never ran: the licence cannot be read.
  }
  const license = status?.license ?? null;
  // A branch copy (D37) has no licence: the branch's other PCs reach it while the cloud cannot be reached.
  const networked = license?.edition === 'offline-host' || license?.edition === 'offline-branch';
  if (!isCopy(config) && (!networked || !['valid', 'grace'].includes(String(license?.state)))) {
    throw Object.assign(new Error(`licence: this laboratory's licence is for this PC only (${license?.edition ?? 'unknown'}, ${license?.state ?? 'unknown'}) — the platform changes it to a server for the laboratory's PCs, then Licence → Check for an update.`), { reason: 'licence' });
  }

  config.gateway = {
    ...config.gateway,
    enabled: true,
    // The installed version's build, through `current` (server/versions.js): an update moves it along.
    labRoot: values.get('lab-root') || path.join(path.dirname(config.programDir), 'lab'),
  };
  const problems = validateServerConfig(config);
  if (problems.length) throw new Error(`The configuration cannot be used:\n - ${problems.join('\n - ')}`);
  writeServerConfig(dataDir, config);
  // Required here, not at the top: pair/devices/revoke need neither, and setup.js brings MongoDB's code with it.
  const firewall = values.has('no-firewall') ? 'skipped' : require('./setup').allowThroughFirewall(config);
  if (values.has('no-service')) return { enabled: true, port: config.gateway.port, firewall };

  const { serviceController } = require('./update');
  const service = serviceController(values.get('service') || undefined);
  await service.stop();
  await service.start();
  for (const end = Date.now() + waitMs; Date.now() < end; ) {
    try {
      const now = JSON.parse(fs.readFileSync(where.status, 'utf8'));
      if (now.gateway?.enabled && now.state === 'running') return { enabled: true, port: config.gateway.port, firewall, addresses: now.gateway.addresses ?? [] };
    } catch {
      // Being rewritten: look again.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  return { enabled: true, port: config.gateway.port, firewall, addresses: [], slow: true };
}

/**
 * @param {string[]} argv
 * @param {{ audit?: (action: 'revoked', details: Record<string, unknown>) => Promise<void> }} [hooks]
 */
async function admin(argv, hooks = {}) {
  const [command, ...rest] = argv;
  const values = flags(rest);
  const dataDir = values.get('data-dir') || defaultDataDir();
  if (command === 'lan') return serveNetwork({ dataDir, values });
  // The backups' settings (D34): any server, LAN host or not.
  if (BACKUP_COMMANDS.includes(command)) return backupAdmin(command, { dataDir, values });
  if (LINK_COMMANDS.includes(command)) return linkAdmin(command, { dataDir, values, audit: hooks.audit });
  const config = loadServerConfig(dataDir);
  const where = paths(dataDir);
  if (!config.gateway.enabled) throw new Error('This server is not set up as a LAN host (setup --lan).');
  const pairing = new PairingStore(where.pairing, { maxDevices: () => config.gateway.maxDevices });

  switch (command) {
    case 'pair': {
      const active = pairing.devices().filter((d) => !d.revokedAt).length;
      if (config.gateway.maxDevices !== null && active >= config.gateway.maxDevices) {
        throw new Error(`This server already has ${active} paired PCs, the most its licence allows. Remove one first.`);
      }
      const { code, expiresAt } = pairing.issueCode(values.get('label') ?? '');
      const fingerprint = fs.existsSync(where.gatewayCert) ? readableFingerprint(spkiFingerprint(fs.readFileSync(where.gatewayCert))) : '';
      return { code, expiresAt, port: config.gateway.port, fingerprint };
    }
    case 'devices':
      return { devices: pairing.devices().map(({ tokenHash: _hidden, ...device }) => device) };
    case 'revoke': {
      const id = values.get('device') ?? '';
      if (!pairing.revoke(id)) throw new Error(`No paired PC with the id ${id}.`);
      await hooks.audit?.('revoked', { deviceId: id });
      return { revoked: id };
    }
    default:
      throw new Error(`Usage: admin.js pair | devices | revoke --device=<id> | lan | ${BACKUP_COMMANDS.join(' | ')} | ${LINK_COMMANDS.join(' | ')}`);
  }
}

/** A removal, in the laboratory's audit log — as the gateway records a pairing. */
async function auditRevocation(dataDir, deviceId) {
  const config = loadServerConfig(dataDir);
  const secrets = JSON.parse(fs.readFileSync(paths(dataDir).secretsFile, 'utf8'));
  const driver = require(path.join(config.serverRoot, 'node_modules', 'mongodb'));
  const uri = `mongodb://root:${encodeURIComponent(secrets.mongoRootPassword)}@127.0.0.1:${config.mongod.port}/${config.database}?replicaSet=${config.mongod.replSet}&authSource=admin`;
  const client = await driver.MongoClient.connect(uri, { serverSelectionTimeoutMS: 5000 });
  try {
    const db = client.db();
    const lab = await db.collection('tenants').findOne({}, { projection: { _id: 1 } });
    const now = new Date();
    await db.collection('audit_logs').insertOne({
      action: 'soft_delete',
      module: 'connected_devices',
      entityId: new driver.ObjectId(deviceId),
      ...(lab ? { tenantId: lab._id } : {}),
      newData: { removedBy: process.env.USERNAME ?? '' },
      userAgent: 'Space Lab Server (administration)',
      createdAt: now,
      updatedAt: now,
    });
  } finally {
    await client.close();
  }
}

if (require.main === module) {
  const argv = process.argv.slice(2);
  const out = flags(argv).get('out');
  const dataDir = flags(argv).get('data-dir') || defaultDataDir();
  const write = (result) => {
    const text = JSON.stringify(result);
    console.log(text);
    if (out) fs.writeFileSync(out, text);
  };
  admin(argv, {
    audit: (_action, details) =>
      auditRevocation(dataDir, String(details.deviceId)).catch((error) => console.error(`audit: ${error.message} (the PC was removed all the same)`)),
  }).then(write, (error) => {
    // `reason` when the refusal has a name the app words itself (`licence`).
    write({ error: error.message, ...(error.reason ? { reason: error.reason } : {}) });
    process.exitCode = 1;
  });
}

module.exports = { admin, serveNetwork, LINK_COMMANDS };
