// @ts-check
'use strict';

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

/**
 * A release key for server bundles (server/bundle.js):
 *
 *   node tools/update-keygen.js --out-private=<file OUTSIDE this repository> --kid=2026-1
 *
 * Writes the private key (PKCS#8 PEM, readable by you alone — keep it offline
 * and backed up) and prints the public key for server/update-keys.js. Refuses
 * to overwrite a key: replacing one would leave every laboratory unable to
 * accept the next update.
 */
const values = new Map(process.argv.slice(2).map((arg) => {
  const [flag, ...rest] = arg.replace(/^--/, '').split('=');
  return [flag, rest.join('=')];
}));
const out = values.get('out-private');
const kid = values.get('kid');
if (!out || !kid) {
  console.error('Usage: node tools/update-keygen.js --out-private=<file> --kid=<id>');
  process.exit(1);
}
const resolved = path.resolve(out);
if (resolved.startsWith(path.resolve(__dirname, '..', '..'))) {
  console.error('Refusing to write a private key inside the repository.');
  process.exit(1);
}
const { privateKey, publicKey } = crypto.generateKeyPairSync('ed25519');
fs.writeFileSync(resolved, privateKey.export({ type: 'pkcs8', format: 'pem' }), { flag: 'wx', mode: 0o600 });
console.log(JSON.stringify({ kid, privateKey: resolved, publicKey: publicKey.export({ type: 'spki', format: 'der' }).toString('base64') }, null, 2));
console.log(`\nAdd to server/update-keys.js:  '${kid}': '<publicKey above>',`);
