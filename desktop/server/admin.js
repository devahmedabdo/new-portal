// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const { loadServerConfig, paths } = require('./config');
const { readableFingerprint, spkiFingerprint } = require('./cert');
const { PairingStore } = require('./pairing');

/**
 * The LAN host's administration: pairing codes and paired PCs.
 *
 *   node admin.js pair    [--label=<who it is for>] [--data-dir=…] [--out=<file>]
 *   node admin.js devices [--data-dir=…] [--out=<file>]
 *   node admin.js revoke  --device=<id> [--data-dir=…] [--out=<file>]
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

/**
 * @param {string[]} argv
 * @param {{ audit?: (action: 'revoked', details: Record<string, unknown>) => Promise<void> }} [hooks]
 */
async function admin(argv, hooks = {}) {
  const [command, ...rest] = argv;
  const values = flags(rest);
  const dataDir = values.get('data-dir') || path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');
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
      throw new Error('Usage: admin.js pair | devices | revoke --device=<id>');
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
  const dataDir = flags(argv).get('data-dir') || path.join(process.env.ProgramData ?? 'C:\\ProgramData', 'SpaceLab', 'server');
  const write = (result) => {
    const text = JSON.stringify(result);
    console.log(text);
    if (out) fs.writeFileSync(out, text);
  };
  admin(argv, {
    audit: (_action, details) =>
      auditRevocation(dataDir, String(details.deviceId)).catch((error) => console.error(`audit: ${error.message} (the PC was removed all the same)`)),
  }).then(write, (error) => {
    write({ error: error.message });
    process.exitCode = 1;
  });
}

module.exports = { admin };
