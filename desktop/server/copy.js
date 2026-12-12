// @ts-check
'use strict';

/**
 * A BRANCH COPY of an online laboratory (D37): this PC's server holding the
 * laboratory the cloud holds, so the branch keeps working when its internet is
 * cut. The lab API does the work (`apps/lab/src/offline/copy` in the backend:
 * it takes the laboratory, follows it, and sends what was done offline); this
 * file is what the server PC's side needs to run one:
 *
 *   - the `copy` section of server.json — which laboratory, at which cloud —
 *     written by setup.js --copy-of and checked here;
 *   - the environment that makes the API a copy (`COPY_*`);
 *   - the collections whose rows the copy SENDS, whose MongoDB pre-images the
 *     supervisor turns on as the database's administrator (the API's own user
 *     may not), so the version each row had before the branch changed it is
 *     known when the cloud checks it.
 *
 * @typedef {{ cloud: string, tenantId: string, code: string, name: string }} CopySettings
 */

/**
 * Mirrors `PUSHED` in the backend's `apps/lab/src/copy/copy-format.ts` —
 * change both (test/copy.test.js compares them when the backend is beside
 * this repository). A collection missing here is still sent; its conflicts
 * just cannot be told from a row the copy made (`baseUnknown`).
 */
const COPY_PUSHED = Object.freeze([
  'patients',
  'doctors',
  'visits',
  'visit_items',
  'results',
  'invoices',
  'payments',
  'expenses',
  'critical_value_alerts',
  'audit_logs',
  // What the analysers sent while the branch worked on the copy (2026-12-03): taken online once.
  'instrument_messages',
]);

/** Not a copy: what DEFAULTS holds. */
const NO_COPY = Object.freeze({ cloud: '', tenantId: '', code: '', name: '' });

/** @param {{ copy?: Partial<CopySettings> } | null | undefined} config */
const isCopy = (config) => typeof config?.copy?.cloud === 'string' && config.copy.cloud.length > 0;

/**
 * The cloud's lab API address, as setup takes it: HTTPS, or plain HTTP to
 * this PC (a developer's cloud, or a test) — never plain HTTP across a
 * network, where the laboratory's rows would travel readable.
 *
 * @param {unknown} value
 * @returns {string | null}
 */
function cloudAddress(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  const local = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && local)) return null;
  if (url.username || url.password || url.search || url.hash) return null;
  return `${url.origin}${url.pathname}`.replace(/\/+$/, '');
}

/**
 * Everything wrong with a `copy` section, as sentences; empty when it is
 * sound or names no copy at all.
 *
 * @param {Partial<CopySettings> | undefined} copy
 */
function copyProblems(copy) {
  if (!copy || !copy.cloud) return [];
  /** @type {string[]} */
  const problems = [];
  if (!cloudAddress(copy.cloud)) problems.push(`copy.cloud must be the cloud's HTTPS address (${copy.cloud})`);
  if (!/^[0-9a-f]{24}$/.test(String(copy.tenantId ?? ''))) problems.push('copy.tenantId must be the laboratory’s id (24 hex)');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(String(copy.code ?? ''))) problems.push('copy.code must be the laboratory’s code');
  if (typeof copy.name !== 'string') problems.push('copy.name must be text');
  return problems;
}

/**
 * The API's environment for a copy: which laboratory it copies, from where.
 * Empty for a server that is not one.
 *
 * @param {{ copy?: Partial<CopySettings> }} config
 * @returns {Record<string, string>}
 */
function copyApiEnv(config) {
  if (!isCopy(config)) return {};
  const copy = /** @type {CopySettings} */ (config.copy);
  return {
    COPY_CLOUD_URL: copy.cloud,
    COPY_TENANT_ID: copy.tenantId,
    COPY_TENANT_CODE: copy.code,
    COPY_TENANT_NAME: copy.name,
  };
}

/**
 * Turns on MongoDB's pre-images for the collections a copy sends — as the
 * database's administrator, at every start (idempotent). A collection not
 * made yet is made with them on. A branch server (D40, branch.js) passes its
 * own list.
 *
 * @param {{ db: (name: string) => { command: (command: object) => Promise<unknown>, createCollection: (name: string, options: object) => Promise<unknown> } }} client a root connection
 * @param {string} database
 * @param {readonly string[]} [names]
 * @returns {Promise<string[]>} the collections it could not set, with why
 */
async function enablePreImages(client, database, names = COPY_PUSHED) {
  const db = client.db(database);
  /** @type {string[]} */
  const failed = [];
  for (const name of names) {
    try {
      await db.command({ collMod: name, changeStreamPreAndPostImages: { enabled: true } });
    } catch (error) {
      const code = /** @type {{ code?: number }} */ (error).code;
      if (code === 26) {
        try {
          await db.createCollection(name, { changeStreamPreAndPostImages: { enabled: true } });
          continue;
        } catch (created) {
          if (/** @type {{ code?: number }} */ (created).code === 48) continue; // made meanwhile
          failed.push(`${name}: ${/** @type {Error} */ (created).message}`);
          continue;
        }
      }
      failed.push(`${name}: ${/** @type {Error} */ (error).message}`);
    }
  }
  return failed;
}

module.exports = { COPY_PUSHED, NO_COPY, isCopy, cloudAddress, copyProblems, copyApiEnv, enablePreImages };
