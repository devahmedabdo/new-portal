// @ts-check
'use strict';

/**
 * The PUBLIC keys a laboratory server trusts a server bundle from, by key id
 * (server/bundle.js). The private halves stay on encrypted media held offline
 * and plugged in only to build a release — never in this repository, never on
 * a server, never on a laboratory's PC.
 *
 * Two from the first release (2026-10-26, the owner's decision): `2026-1`
 * signs; `2026-2` is the STANDBY, kept apart from it. A server trusts only
 * the keys inside its own installed version, so with one key only, losing it
 * would leave every installed server unable to take another update; with the
 * standby, a release signed by it can retire a lost or stolen primary.
 *
 * A key is made with
 *
 *   node tools/update-keygen.js --out-private=<a path outside this repository> --kid=<id>
 *
 * which prints the public key to put here. With no key here every bundle is
 * refused (unless a developer deliberately allows unsigned ones), so an
 * unconfigured build fails closed.
 *
 * Rotating: add the new key beside the old, sign with the new kid, and remove
 * the old once no laboratory runs a version that only knows the old one.
 *
 * @type {Record<string, string>}
 */
const UPDATE_PUBLIC_KEYS = {
  '2026-1': 'MCowBQYDK2VwAyEAvOs0LJI3xH0X0X6pFgMNzZuWcZiSZEXWTNt3zw2Q6XQ=',
  '2026-2': 'MCowBQYDK2VwAyEA7wy1rh8byVrSd+vcDohPOKA0ASRxAgLOQMnHQz823sw=',
};

module.exports = { UPDATE_PUBLIC_KEYS };
