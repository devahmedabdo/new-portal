// @ts-check
'use strict';

const https = require('node:https');
const os = require('node:os');
const { randomBytes } = require('node:crypto');

const { spkiFingerprint } = require('./cert');
const { claimProof, hostProof } = require('./pairing');

/**
 * The client side of pairing (see pairing.js) — used by the desktop app's
 * main process, never by a page.
 *
 * The server's certificate is NOT trusted while pairing — no certificate
 * authority knows it. What is checked instead is that the server proves it
 * knows the one-time code for the certificate fingerprint THIS PC sees; only
 * then is that fingerprint returned to be pinned.
 */

/**
 * @param {{ url: string, code: string, deviceName?: string, timeoutMs?: number }} options
 * @returns {Promise<{ url: string, fingerprint: string, deviceId: string, token: string }>}
 */
function pairWithHost({ url, code, deviceName = os.hostname(), timeoutMs = 15_000 }) {
  const target = new URL(url);
  if (target.protocol !== 'https:') return Promise.reject(new Error('A laboratory server is reached over https only.'));
  const clientNonce = randomBytes(24).toString('base64url');

  return new Promise((resolve, reject) => {
    const request = https.request(
      {
        host: target.hostname.replace(/^\[|\]$/g, ''),
        port: target.port || 443,
        path: '/host/pairing/claim',
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The certificate is checked by the proofs below, not by a CA.
        rejectUnauthorized: false,
        // A fresh connection: the proof is about THIS connection's certificate.
        agent: false,
        timeout: timeoutMs,
      },
      (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk) => (body += chunk));
        response.on('end', () => {
          /** @type {any} */
          let reply = {};
          try {
            reply = JSON.parse(body);
          } catch {
            // handled below
          }
          if (response.statusCode !== 200) {
            const reason = reply?.reason ?? `status ${response.statusCode}`;
            const error = new Error(reason);
            /** @type {any} */ (error).reason = reason;
            return reject(error);
          }
          const peer = /** @type {import('node:tls').TLSSocket} */ (response.socket).getPeerCertificate(false);
          if (!peer?.raw) return reject(new Error('The server presented no certificate.'));
          const fingerprint = spkiFingerprint(peer.raw);
          // The server must prove the code for the certificate THIS PC sees.
          if (reply.hostProof !== hostProof(code, clientNonce, fingerprint, reply.deviceId)) {
            const error = new Error('The server could not prove it knows the code — it may not be the laboratory server. Nothing was saved.');
            /** @type {any} */ (error).reason = 'host-not-proved';
            return reject(error);
          }
          resolve({ url: target.origin, fingerprint, deviceId: reply.deviceId, token: reply.token });
        });
      },
    );
    request.on('timeout', () => request.destroy(new Error('The server did not answer.')));
    request.on('error', reject);
    // The proof needs the fingerprint of the certificate this connection got.
    request.on('socket', (socket) => {
      socket.once('secureConnect', () => {
        const peer = /** @type {import('node:tls').TLSSocket} */ (socket).getPeerCertificate(false);
        const fingerprint = peer?.raw ? spkiFingerprint(peer.raw) : '';
        request.end(JSON.stringify({ clientNonce, deviceName, proof: claimProof(code, clientNonce, fingerprint) }));
      });
    });
  });
}

module.exports = { pairWithHost };
