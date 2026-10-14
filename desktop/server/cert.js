// @ts-check
'use strict';

const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const { X509Certificate, createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign } = require('node:crypto');

/**
 * The host gateway's TLS certificate: self-signed, ECDSA P-256, made on the
 * laboratory's server PC.
 *
 * No certificate authority vouches for it, and none needs to: a client PC
 * PINS it at pairing (the SPKI fingerprint below), and from then on accepts
 * that key and no other for this server. The pin is on the KEY, so a
 * certificate re-issued with the same key (at expiry, or when the PC's
 * address changes) keeps every pairing.
 *
 * Node can parse certificates but not make them, so the few DER structures an
 * X.509 v3 certificate needs are written here — and every certificate made is
 * read back by Node's own parser before it is used.
 */

// ── DER, the parts a certificate uses ──────────────────────────────────────

function length(n) {
  if (n < 0x80) return Buffer.from([n]);
  const bytes = [];
  for (let v = n; v > 0; v >>= 8) bytes.unshift(v & 0xff);
  return Buffer.from([0x80 | bytes.length, ...bytes]);
}
const tlv = (tag, ...parts) => {
  const content = Buffer.concat(parts);
  return Buffer.concat([Buffer.from([tag]), length(content.length), content]);
};
const sequence = (...parts) => tlv(0x30, ...parts);
const set = (...parts) => tlv(0x31, ...parts);
const explicit = (n, ...parts) => tlv(0xa0 + n, ...parts);
const octets = (content) => tlv(0x04, content);
const bits = (content, unused = 0) => tlv(0x03, Buffer.from([unused]), content);
const boolean = (value) => tlv(0x01, Buffer.from([value ? 0xff : 0x00]));
const utf8 = (text) => tlv(0x0c, Buffer.from(text, 'utf8'));
function integer(bytes) {
  // Positive: a leading 0x00 when the high bit is set.
  return tlv(0x02, bytes[0] & 0x80 ? Buffer.concat([Buffer.from([0]), bytes]) : bytes);
}
function oid(dotted) {
  const [a, b, ...rest] = dotted.split('.').map(Number);
  const out = [40 * a + b];
  for (const n of rest) {
    const chunk = [];
    let v = n;
    do {
      chunk.unshift(v & 0x7f);
      v >>= 7;
    } while (v > 0);
    for (let i = 0; i < chunk.length - 1; i++) chunk[i] |= 0x80;
    out.push(...chunk);
  }
  return tlv(0x06, Buffer.from(out));
}
function time(date) {
  const pad = (n) => String(n).padStart(2, '0');
  const body = `${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
  const year = date.getUTCFullYear();
  // UTCTime until 2049, GeneralizedTime after (RFC 5280 §4.1.2.5).
  return year < 2050 ? tlv(0x17, Buffer.from(`${pad(year % 100)}${body}`)) : tlv(0x18, Buffer.from(`${year}${body}`));
}

const ECDSA_SHA256 = '1.2.840.10045.4.3.2';

function ipBytes(address) {
  if (address.includes(':')) {
    const [head, tail = ''] = address.split('::');
    const left = head ? head.split(':') : [];
    const right = tail ? tail.split(':') : [];
    const groups = address.includes('::') ? [...left, ...Array(8 - left.length - right.length).fill('0'), ...right] : left;
    return Buffer.from(groups.flatMap((g) => [parseInt(g, 16) >> 8, parseInt(g, 16) & 0xff]));
  }
  return Buffer.from(address.split('.').map(Number));
}

/**
 * The names a certificate is good for: this PC's host name and every address
 * it has on a network, plus loopback.
 */
function localNames() {
  const ips = new Set(['127.0.0.1', '::1']);
  for (const list of Object.values(os.networkInterfaces())) {
    for (const entry of list ?? []) if (!entry.internal && !entry.address.startsWith('fe80')) ips.add(entry.address.split('%')[0]);
  }
  return { dns: [...new Set(['localhost', os.hostname()])], ips: [...ips] };
}

/**
 * A self-signed certificate for `privateKey`.
 *
 * @param {{ privateKey: import('node:crypto').KeyObject, publicKey: import('node:crypto').KeyObject, dns: string[], ips: string[], days?: number, now?: Date }} options
 */
function selfSignedCertificate({ privateKey, publicKey, dns, ips, days = 5 * 365, now = new Date() }) {
  const name = sequence(set(sequence(oid('2.5.4.3'), utf8('Space Lab Server'))), set(sequence(oid('2.5.4.10'), utf8('Space Lab'))));
  const notBefore = new Date(now.getTime() - 24 * 3600 * 1000);
  const notAfter = new Date(now.getTime() + days * 24 * 3600 * 1000);
  const altNames = sequence(...dns.map((d) => tlv(0x82, Buffer.from(d, 'ascii'))), ...ips.map((ip) => tlv(0x87, ipBytes(ip))));
  const extensions = explicit(
    3,
    sequence(
      sequence(oid('2.5.29.17'), octets(altNames)),
      sequence(oid('2.5.29.19'), boolean(true), octets(sequence())), // not a CA
      sequence(oid('2.5.29.15'), boolean(true), octets(bits(Buffer.from([0x80]), 7))), // digitalSignature
      sequence(oid('2.5.29.37'), octets(sequence(oid('1.3.6.1.5.5.7.3.1')))), // serverAuth
    ),
  );
  const serial = randomBytes(16);
  serial[0] &= 0x7f;
  const tbs = sequence(
    explicit(0, integer(Buffer.from([2]))), // v3
    integer(serial),
    sequence(oid(ECDSA_SHA256)),
    name,
    sequence(time(notBefore), time(notAfter)),
    name,
    publicKey.export({ type: 'spki', format: 'der' }),
    extensions,
  );
  const signature = sign('sha256', tbs, privateKey); // DER ECDSA-Sig-Value
  const der = sequence(tbs, sequence(oid(ECDSA_SHA256)), bits(signature));
  const pem = `-----BEGIN CERTIFICATE-----\n${der.toString('base64').match(/.{1,64}/g)?.join('\n')}\n-----END CERTIFICATE-----\n`;
  // Read back by Node's own parser and its signature checked, before anything uses it.
  const parsed = new X509Certificate(pem);
  if (!parsed.verify(publicKey)) throw new Error('The certificate made does not verify.');
  return pem;
}

/** A new key and its certificate. */
function createGatewayIdentity(names = localNames()) {
  const { privateKey, publicKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  return {
    keyPem: /** @type {string} */ (privateKey.export({ type: 'pkcs8', format: 'pem' })),
    certPem: selfSignedCertificate({ privateKey, publicKey, ...names }),
  };
}

/**
 * What a client pins: SHA-256 of the certificate's SubjectPublicKeyInfo,
 * base64 — the key, not the certificate, so a re-issued certificate with the
 * same key matches.
 *
 * @param {string | Buffer | X509Certificate} certificate PEM, DER or parsed
 */
function spkiFingerprint(certificate) {
  const cert = certificate instanceof X509Certificate ? certificate : new X509Certificate(certificate);
  return createHash('sha256').update(cert.publicKey.export({ type: 'spki', format: 'der' })).digest('base64');
}

/** The fingerprint as people compare it: groups of four, upper case, from base32 of the first 15 bytes. */
function readableFingerprint(fingerprint) {
  const alphabet = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  const bytes = Buffer.from(fingerprint, 'base64').subarray(0, 15);
  let bitsBuffer = 0;
  let count = 0;
  let out = '';
  for (const byte of bytes) {
    bitsBuffer = (bitsBuffer << 8) | byte;
    count += 8;
    while (count >= 5) {
      out += alphabet[(bitsBuffer >> (count - 5)) & 31];
      count -= 5;
    }
  }
  return out.match(/.{1,4}/g)?.join('-') ?? out;
}

/**
 * The gateway's key and certificate, on disk. The key is made once and kept
 * with the secrets; the certificate is issued again from it at every start, so
 * it names the PC's addresses of the day while every client's pin — on the key
 * — keeps matching.
 *
 * @param {{ keyFile: string, certFile: string }} files
 * @param {(line: string) => void} log
 * @param {(file: string) => string} restrict
 */
function ensureGatewayIdentity({ keyFile, certFile }, log, restrict) {
  let keyPem;
  if (fs.existsSync(keyFile)) {
    keyPem = fs.readFileSync(keyFile, 'utf8');
  } else {
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    keyPem = /** @type {string} */ (generateKeyPairSync('ec', { namedCurve: 'P-256' }).privateKey.export({ type: 'pkcs8', format: 'pem' }));
    fs.writeFileSync(keyFile, keyPem, { flag: 'wx' });
    const problem = restrict(keyFile);
    if (problem) log(`gateway: could not restrict ${keyFile}: ${problem}`);
    log('gateway: key created');
  }
  const privateKey = createPrivateKey(keyPem);
  const certPem = selfSignedCertificate({ privateKey, publicKey: createPublicKey(privateKey), ...localNames() });
  fs.mkdirSync(path.dirname(certFile), { recursive: true });
  fs.writeFileSync(certFile, certPem);
  return { keyPem, certPem };
}

module.exports = { ensureGatewayIdentity, createGatewayIdentity, selfSignedCertificate, spkiFingerprint, readableFingerprint, localNames, ipBytes };
