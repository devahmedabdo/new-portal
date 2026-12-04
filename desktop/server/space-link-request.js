// @ts-check
'use strict';

const { createHash, createPrivateKey, createPublicKey, sign } = require('node:crypto');

/**
 * What the laboratory's server shows the Space Link relay to be let in (D38):
 * its licence file as it is, and a request made NOW, signed with its
 * installation's own key — the platform's `ActivationRequest`, which the relay
 * verifies with the platform's own code (`verifyActivationRequest` in the
 * backend's libs/common/src/license/license-core.ts).
 *
 * `canonicalJson` and the request's shape MIRROR that file: change both, or
 * every signature this makes is refused as `request`. No `machine`: the relay
 * leaves the PC to this server, whose licence is `other-machine` on a copy —
 * and a server whose licence is not usable never dials in at all.
 */

/** JSON with keys sorted at every level and no spaces: the exact bytes signed. */
function canonicalJson(value) {
  if (value === null || typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value);
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) throw new Error('Whole numbers only.');
    return String(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (typeof value === 'object') {
    const entries = Object.entries(value)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
  }
  throw new Error(`Cannot hold ${typeof value}.`);
}

/**
 * @param {{ id: string, code: string, name: string }} laboratory  as the licence names it
 * @param {string} installationPem  the installation's private key (PKCS#8 PEM)
 * @param {Date} [now]
 */
function linkRequest(laboratory, installationPem, now = new Date()) {
  const privateKey = createPrivateKey(installationPem);
  const spki = createPublicKey(privateKey).export({ type: 'spki', format: 'der' });
  const body = {
    schema: 1,
    laboratory: { id: laboratory.id, code: laboratory.code, name: laboratory.name },
    installation: createHash('sha256').update(spki).digest('base64url'),
    installationKey: spki.toString('base64'),
    createdAt: now.toISOString(),
  };
  return { ...body, signature: sign(null, Buffer.from(canonicalJson(body)), privateKey).toString('base64') };
}

/** A header's value: base64url of the JSON — what the relay decodes. @param {string} json */
const headerValue = (json) => Buffer.from(json, 'utf8').toString('base64url');

/**
 * The tunnel's two headers, from the licence file's text and the installation key.
 * @param {string} licenceText  the licence file, as it is on disk
 * @param {string} installationPem
 * @param {Date} [now]
 */
function tunnelHeaders(licenceText, installationPem, now = new Date()) {
  const licence = JSON.parse(licenceText);
  return {
    'x-space-link-licence': headerValue(JSON.stringify(licence)),
    'x-space-link-request': headerValue(JSON.stringify(linkRequest(licence.payload.laboratory, installationPem, now))),
  };
}

module.exports = { canonicalJson, linkRequest, tunnelHeaders };
