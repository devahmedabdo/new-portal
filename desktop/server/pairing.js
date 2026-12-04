// @ts-check
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash, createHmac, randomBytes, timingSafeEqual } = require('node:crypto');

const { writeAtomic } = require('./config');

/**
 * Pairing a client PC with the laboratory's server, and recognising it after.
 *
 * The host's administrator issues a ONE-TIME CODE (12 characters, 60 bits,
 * valid ten minutes, five tries) and reads it to whoever is at the new PC.
 * Both sides then prove they know it — over TLS, before the client trusts the
 * server's certificate — and each proof covers the certificate fingerprint THAT
 * side sees:
 *
 *   client → host   claimProof = HMAC(code, "claim" | clientNonce | fingerprint the client sees)
 *   host → client   hostProof  = HMAC(code, "host"  | clientNonce | fingerprint the host has | deviceId)
 *
 *  - Someone in the middle, with a certificate of their own, makes the
 *    fingerprints differ: the host refuses the client's proof, and could not
 *    forge its own. Relaying the TLS untouched changes nothing they can read.
 *  - A fake host that never saw the code cannot produce `hostProof`, so the
 *    client never pins its certificate.
 *  - 60 bits cannot be guessed in five tries, nor worked out from a proof in
 *    the seconds a pairing waits.
 *
 * The client then PINS the fingerprint and keeps a DEVICE TOKEN, which the
 * gateway requires on every request. Only the token's hash is stored here.
 *
 * Codes and devices are kept in `pairing/` under the server's data folder,
 * which only Administrators and the service can write: issuing a code or
 * removing a device needs administrator rights on the server PC.
 */

const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ'; // Crockford: no I, L, O, U
const CODE_TTL_MS = 10 * 60_000;
const CODE_TRIES = 5;

/** A code as typed: upper case, without dashes or spaces, with the look-alikes read as digits. */
function normalizeCode(text) {
  return String(text ?? '')
    .toUpperCase()
    .replace(/[\s-]/g, '')
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1');
}

function newCode() {
  const bytes = randomBytes(8);
  let value = 0n;
  for (const byte of bytes) value = (value << 8n) | BigInt(byte);
  let code = '';
  for (let i = 0; i < 12; i++) {
    code += ALPHABET[Number(value & 31n)];
    value >>= 5n;
  }
  return `${code.slice(0, 4)}-${code.slice(4, 8)}-${code.slice(8)}`;
}

/** The HMAC key a code stands for. Only this is stored; the code is shown once. */
const codeKey = (code) => createHash('sha256').update(`space-lab-pairing|${normalizeCode(code)}`).digest();
const hmac = (key, ...parts) => createHmac('sha256', key).update(parts.join('|')).digest('base64url');
const same = (a, b) => {
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
};

/** @param {string | Buffer} key @param {string} clientNonce @param {string} fingerprint */
const claimProof = (key, clientNonce, fingerprint) => hmac(typeof key === 'string' ? codeKey(key) : key, 'claim', clientNonce, fingerprint);
/** @param {string | Buffer} key @param {string} clientNonce @param {string} fingerprint @param {string} deviceId */
const hostProof = (key, clientNonce, fingerprint, deviceId) => hmac(typeof key === 'string' ? codeKey(key) : key, 'host', clientNonce, fingerprint, deviceId);

const tokenHash = (token) => createHash('sha256').update(String(token)).digest('hex');

/**
 * @typedef {{ key: string, label: string, createdAt: string, expiresAt: string, triesLeft: number }} StoredCode
 * @typedef {{ id: string, name: string, tokenHash: string, pairedAt: string, revokedAt?: string, lastSeenAt?: string }} StoredDevice
 */

class PairingStore {
  /** @param {string} dir @param {{ now?: () => number, maxDevices?: () => number | null }} [options] */
  constructor(dir, { now = Date.now, maxDevices = () => null } = {}) {
    this.dir = dir;
    this.codesFile = path.join(dir, 'codes.json');
    this.devicesFile = path.join(dir, 'devices.json');
    this.now = now;
    this.maxDevices = maxDevices;
    /** @type {{ mtimeMs: number, devices: StoredDevice[] } | null} */
    this.cache = null;
    /** When each device's `lastSeenAt` was last written (`seen`). @type {Map<string, number>} */
    this.lastWrites = new Map();
  }

  /** @returns {StoredCode[]} */
  codes() {
    try {
      return JSON.parse(fs.readFileSync(this.codesFile, 'utf8'));
    } catch {
      return [];
    }
  }

  /** @returns {StoredDevice[]} */
  devices() {
    try {
      const { mtimeMs } = fs.statSync(this.devicesFile);
      if (this.cache?.mtimeMs !== mtimeMs) this.cache = { mtimeMs, devices: JSON.parse(fs.readFileSync(this.devicesFile, 'utf8')) };
      return this.cache.devices;
    } catch {
      return [];
    }
  }

  /** @param {StoredCode[]} codes */
  saveCodes(codes) {
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.codesFile, JSON.stringify(codes, null, 2));
  }

  /** @param {StoredDevice[]} devices */
  saveDevices(devices) {
    fs.mkdirSync(this.dir, { recursive: true });
    writeAtomic(this.devicesFile, JSON.stringify(devices, null, 2));
    this.cache = null;
  }

  /** Live codes only; expired and used-up ones are dropped as a side effect. */
  liveCodes() {
    const now = this.now();
    const live = this.codes().filter((c) => Date.parse(c.expiresAt) > now && c.triesLeft > 0);
    return live;
  }

  /** A new one-time code, valid ten minutes. Returned once; only its HMAC key is kept. */
  issueCode(label = '') {
    const code = newCode();
    const now = this.now();
    this.saveCodes([
      ...this.liveCodes(),
      { key: codeKey(code).toString('base64'), label, createdAt: new Date(now).toISOString(), expiresAt: new Date(now + CODE_TTL_MS).toISOString(), triesLeft: CODE_TRIES },
    ]);
    return { code, expiresAt: new Date(now + CODE_TTL_MS).toISOString() };
  }

  /**
   * A client's claim. On success the code is used up and the device is
   * recorded; on failure every live code loses a try (the host cannot tell
   * which one a wrong proof was aimed at).
   *
   * @param {{ clientNonce: string, deviceName: string, proof: string, hostFingerprint: string }} claim
   * @returns {{ ok: true, deviceId: string, token: string, hostProof: string } | { ok: false, reason: 'no-code' | 'wrong-code' | 'device-limit' | 'bad-request' }}
   */
  claim({ clientNonce, deviceName, proof, hostFingerprint }) {
    if (!/^[A-Za-z0-9_-]{16,128}$/.test(String(clientNonce)) || typeof proof !== 'string' || typeof deviceName !== 'string') return { ok: false, reason: 'bad-request' };
    const codes = this.liveCodes();
    if (!codes.length) return { ok: false, reason: 'no-code' };
    const match = codes.find((c) => same(claimProof(Buffer.from(c.key, 'base64'), clientNonce, hostFingerprint), proof));
    if (!match) {
      this.saveCodes(codes.map((c) => ({ ...c, triesLeft: c.triesLeft - 1 })));
      return { ok: false, reason: 'wrong-code' };
    }
    const max = this.maxDevices();
    const active = this.devices().filter((d) => !d.revokedAt);
    if (max !== null && active.length >= max) return { ok: false, reason: 'device-limit' };

    this.saveCodes(codes.filter((c) => c !== match));
    // 24 hex characters: an ObjectId, so the laboratory's audit log can name it.
    const deviceId = randomBytes(12).toString('hex');
    const token = randomBytes(32).toString('base64url');
    this.saveDevices([
      ...this.devices(),
      { id: deviceId, name: deviceName.slice(0, 80) || 'PC', tokenHash: tokenHash(token), pairedAt: new Date(this.now()).toISOString() },
    ]);
    return { ok: true, deviceId, token, hostProof: hostProof(Buffer.from(match.key, 'base64'), clientNonce, hostFingerprint, deviceId) };
  }

  /**
   * A BROWSER's claim — a phone linking itself through Space Link (D38) — with
   * the code itself, typed or carried in a link. A browser cannot see the
   * certificate it is talking through (the platform's, not this server's), so
   * there is no fingerprint to prove anything over: the code is the whole
   * proof, which is why it has 60 bits, ten minutes and five tries, and why the
   * page asking for it is rate-limited as well. Same bookkeeping as `claim`.
   *
   * @param {{ code: string, deviceName: string }} claim
   * @returns {{ ok: true, deviceId: string, credential: string } | { ok: false, reason: 'no-code' | 'wrong-code' | 'device-limit' | 'bad-request' }}
   */
  claimCode({ code, deviceName }) {
    const typed = normalizeCode(code);
    if (!/^[0-9A-Z]{12}$/.test(typed) || typeof deviceName !== 'string') return { ok: false, reason: 'bad-request' };
    const codes = this.liveCodes();
    if (!codes.length) return { ok: false, reason: 'no-code' };
    const key = codeKey(typed).toString('base64');
    const match = codes.find((c) => same(c.key, key));
    if (!match) {
      this.saveCodes(codes.map((c) => ({ ...c, triesLeft: c.triesLeft - 1 })));
      return { ok: false, reason: 'wrong-code' };
    }
    const max = this.maxDevices();
    if (max !== null && this.devices().filter((d) => !d.revokedAt).length >= max) return { ok: false, reason: 'device-limit' };

    this.saveCodes(codes.filter((c) => c !== match));
    const deviceId = randomBytes(12).toString('hex');
    const token = randomBytes(32).toString('base64url');
    this.saveDevices([
      ...this.devices(),
      { id: deviceId, name: deviceName.trim().slice(0, 80) || match.label || 'Phone', tokenHash: tokenHash(token), pairedAt: new Date(this.now()).toISOString() },
    ]);
    return { ok: true, deviceId, credential: `${deviceId}.${token}` };
  }

  /**
   * Notes that a device was used, for "last used" beside it — written at most
   * once every ten minutes per device, so a busy phone costs no disk.
   * @param {string} deviceId
   */
  seen(deviceId) {
    const now = this.now();
    if (now - (this.lastWrites.get(deviceId) ?? 0) < 10 * 60_000) return;
    this.lastWrites.set(deviceId, now);
    try {
      this.saveDevices(this.devices().map((d) => (d.id === deviceId ? { ...d, lastSeenAt: new Date(now).toISOString() } : d)));
    } catch {
      // A note, never a failure.
    }
  }

  /**
   * The device a credential (`<deviceId>.<token>`) belongs to, if it is paired
   * and not removed.
   * @param {string | undefined} credential
   */
  verify(credential) {
    const [id, token] = String(credential ?? '').split('.');
    if (!id || !token) return null;
    const device = this.devices().find((d) => d.id === id && !d.revokedAt);
    return device && same(device.tokenHash, tokenHash(token)) ? device : null;
  }

  /** Removes a device: its token stops working at its next request. */
  revoke(deviceId) {
    let found = false;
    this.saveDevices(this.devices().map((d) => (d.id === deviceId && !d.revokedAt ? ((found = true), { ...d, revokedAt: new Date(this.now()).toISOString() }) : d)));
    return found;
  }
}

module.exports = { PairingStore, normalizeCode, codeKey, claimProof, hostProof, newCode, CODE_TTL_MS, CODE_TRIES };
