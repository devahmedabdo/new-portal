// @ts-check
'use strict';

/**
 * The PUBLIC keys a laboratory server trusts a server bundle from, by key id
 * (server/bundle.js). The private halves stay on the machine that builds
 * releases — never in this repository, never on a laboratory's PC.
 *
 * EMPTY until the release key is generated:
 *
 *   node tools/update-keygen.js --out-private=<a path outside this repository> --kid=2026-1
 *
 * prints the public key to put here. With no key here every bundle is
 * refused (unless a developer deliberately allows unsigned ones), so an
 * unconfigured build fails closed.
 *
 * Rotating: add the new key beside the old, sign with the new kid, and remove
 * the old once no laboratory runs a version that only knows the old one.
 *
 * @type {Record<string, string>}
 */
const UPDATE_PUBLIC_KEYS = {};

module.exports = { UPDATE_PUBLIC_KEYS };
