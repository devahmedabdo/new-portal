#!/usr/bin/env node
'use strict';

/**
 * A REAL laboratory-server gateway to try the app against — the desktop
 * server's own gateway, pairing store and certificate (desktop/server), in
 * front of a lab build and a lab API — without installing a server.
 *
 *   node android/tools/test-gateway.js [--port=8443] [--api=5010] [--lab=dist/lab/browser]
 *                                      [--dir=<state folder>] [--new-key] [--max=<devices>] [--control=<port>]
 *
 * Prints one JSON line on stdout — { port, fingerprint, readable, code } — then
 * reads commands on stdin: `code` (a new pairing code, printed the same way),
 * `devices`, `revoke <deviceId>`, `quit`. The emulator reaches it at 10.0.2.2.
 * The key is kept in --dir, so a device stays paired across restarts; --new-key
 * makes another (what a reinstalled server looks like to a paired device).
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const readline = require('node:readline');

const ROOT = path.resolve(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'desktop', 'server');
const { createGatewayIdentity, spkiFingerprint, readableFingerprint } = require(path.join(SERVER, 'cert'));
const { startGateway } = require(path.join(SERVER, 'gateway'));
const { PairingStore } = require(path.join(SERVER, 'pairing'));

const arg = (name, fallback) => {
  const hit = process.argv.find((a) => a === `--${name}` || a.startsWith(`--${name}=`));
  if (!hit) return fallback;
  return hit.includes('=') ? hit.slice(hit.indexOf('=') + 1) : true;
};

async function main() {
  const port = Number(arg('port', 8443));
  const apiPort = Number(arg('api', 5010));
  const labRoot = path.resolve(ROOT, String(arg('lab', path.join('dist', 'lab', 'browser'))));
  const dir = path.resolve(String(arg('dir', path.join(os.tmpdir(), 'space-lab-test-gateway'))));
  const max = arg('max', null);
  fs.mkdirSync(dir, { recursive: true });

  const keyFile = path.join(dir, 'key.pem');
  const certFile = path.join(dir, 'cert.pem');
  if (arg('new-key', false) || !fs.existsSync(keyFile) || !fs.existsSync(certFile)) {
    const names = { dns: ['localhost', os.hostname().toLowerCase()], ips: ['127.0.0.1', '10.0.2.2', ...lanAddresses()] };
    const { keyPem, certPem } = createGatewayIdentity(names);
    fs.writeFileSync(keyFile, keyPem);
    fs.writeFileSync(certFile, certPem);
  }
  const keyPem = fs.readFileSync(keyFile, 'utf8');
  const certPem = fs.readFileSync(certFile, 'utf8');
  const fingerprint = spkiFingerprint(certPem);

  const pairing = new PairingStore(path.join(dir, 'pairing'), { maxDevices: () => (max === null ? null : Number(max)) });
  await startGateway({
    keyPem, certPem, port, bindHost: '0.0.0.0', apiPort, labRoot, pairing, version: 'test',
    log: (line) => process.stderr.write(`${line}\n`),
  });

  const say = (extra) => process.stdout.write(`${JSON.stringify({ port, fingerprint, readable: readableFingerprint(fingerprint), ...extra })}\n`);
  say({ code: pairing.issueCode('android test').code, addresses: lanAddresses() });

  const command = (line) => {
    const [name, value] = line.trim().split(/\s+/);
    if (name === 'code') return { code: pairing.issueCode('android test').code };
    if (name === 'devices') return { devices: pairing.devices() };
    if (name === 'revoke') return { revoked: pairing.revoke(value) };
    if (name === 'quit') process.exit(0);
    return { unknown: name };
  };
  readline.createInterface({ input: process.stdin }).on('line', (line) => say(command(line)));

  // The same commands over HTTP on 127.0.0.1, for a script that has no stdin to write to:
  // GET http://127.0.0.1:<control>/code | /devices | /revoke/<deviceId> | /quit
  const control = arg('control', null);
  if (control) {
    require('node:http')
      .createServer((request, response) => {
        const reply = command((request.url || '/').slice(1).replace('/', ' '));
        response.writeHead(200, { 'content-type': 'application/json' });
        response.end(JSON.stringify(reply));
      })
      .listen(Number(control), '127.0.0.1');
  }
}

function lanAddresses() {
  return Object.values(os.networkInterfaces()).flat().filter((a) => a && a.family === 'IPv4' && !a.internal).map((a) => a.address);
}

main().catch((error) => {
  process.stderr.write(`${error.stack || error}\n`);
  process.exit(1);
});
