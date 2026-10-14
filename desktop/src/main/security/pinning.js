// @ts-check
'use strict';

/**
 * The certificate decision for a LAN client, as Chromium's verify procedure
 * takes it:
 *
 *    0  accept     the paired server's name, with the key pinned at pairing
 *   -2  refuse     the paired server's name, with ANY other key — even one a
 *                  certificate authority vouches for: a different key there is
 *                  a different machine, whatever its certificate says
 *   -3  default    every other name: Chromium's own verification, unchanged
 *
 * @param {{ hostname: string, fingerprint: string | null, pinnedHostname: string | null, pinnedFingerprint: string }} input
 *   `fingerprint` is the presented certificate's SPKI fingerprint, null if unreadable
 * @returns {0 | -2 | -3}
 */
function pinDecision({ hostname, fingerprint, pinnedHostname, pinnedFingerprint }) {
  const bare = (name) => String(name ?? '').replace(/^\[|\]$/g, '').toLowerCase();
  if (!pinnedHostname || bare(hostname) !== bare(pinnedHostname)) return -3;
  return fingerprint && pinnedFingerprint && fingerprint === pinnedFingerprint ? 0 : -2;
}

module.exports = { pinDecision };
