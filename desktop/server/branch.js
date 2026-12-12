// @ts-check
'use strict';

const { COPY_PUSHED, cloudAddress } = require('./copy');

/**
 * An offline laboratory's BRANCH SERVER (D40): this PC's server holds the whole
 * laboratory, works on its own at every moment, and syncs with the laboratory's
 * MAIN server in the background — through the main's Space Link, linked there
 * with a one-time code as a phone is. The lab API does the work (backend
 * `apps/lab/src/offline/branch`); this file is what the server PC's side needs:
 *
 *   - the `branch` section of server.json — which laboratory, and where its
 *     main server is — written by setup.js --branch-of and checked here;
 *   - the environment that makes the API a branch server (`BRANCH_*`);
 *   - the collections whose MongoDB pre-images the supervisor turns on, as the
 *     database's administrator, before the API starts (the rest come from what
 *     the API's `/health` lists).
 *
 * Unlike a branch copy (D37, copy.js), a branch server is a laboratory server
 * in every other way: its own licence (`offline-branch`, issued by the
 * platform), its own backups, its own PCs on its own network. What it never
 * does is open a Space Link of its own: its licence names the main's code, and
 * its tunnel would take the main's place (the relay refuses it as well).
 *
 * @typedef {{ main: string, tenantId: string, code: string, name: string }} BranchSettings
 */

/**
 * Mirrors `BRANCH_PUSHED` in the backend's `apps/lab/src/copy/copy-format.ts`:
 * the copy's day's work and the days it closes — change both
 * (test/branch.test.js compares them when the backend is beside this repository).
 */
const BRANCH_PUSHED = Object.freeze([...COPY_PUSHED, 'daily_closings']);

/** Not a branch server: what DEFAULTS holds. */
const NO_BRANCH = Object.freeze({ main: '', tenantId: '', code: '', name: '' });

/** @param {{ branch?: Partial<BranchSettings> } | null | undefined} config */
const isBranch = (config) => typeof config?.branch?.main === 'string' && config.branch.main.length > 0;

/**
 * Everything wrong with a `branch` section, as sentences; empty when it is
 * sound or names no branch server at all.
 *
 * @param {Partial<BranchSettings> | undefined} branch
 */
function branchProblems(branch) {
  if (!branch || !branch.main) return [];
  /** @type {string[]} */
  const problems = [];
  // HTTPS, or plain HTTP to this PC (a developer's main, or a test): never the laboratory's rows readable on a network.
  if (!cloudAddress(branch.main)) problems.push(`branch.main must be the main server's HTTPS address (${branch.main})`);
  if (!/^[0-9a-f]{24}$/.test(String(branch.tenantId ?? ''))) problems.push('branch.tenantId must be the laboratory’s id (24 hex)');
  if (!/^[a-z0-9][a-z0-9-]{0,39}$/.test(String(branch.code ?? ''))) problems.push('branch.code must be the laboratory’s code');
  if (typeof branch.name !== 'string') problems.push('branch.name must be text');
  return problems;
}

/**
 * The API's environment for a branch server: which laboratory, whose main is
 * where. Empty for a server that is not one.
 *
 * @param {{ branch?: Partial<BranchSettings> }} config
 * @returns {Record<string, string>}
 */
function branchApiEnv(config) {
  if (!isBranch(config)) return {};
  const branch = /** @type {BranchSettings} */ (config.branch);
  return {
    BRANCH_MAIN_URL: branch.main,
    BRANCH_TENANT_ID: branch.tenantId,
    BRANCH_TENANT_CODE: branch.code,
    BRANCH_TENANT_NAME: branch.name,
  };
}

/**
 * The collections the supervisor turns pre-images on for: at a start, the
 * day's work (`BRANCH_PUSHED`); at a health check, what the API lists as still
 * without them (`branch.preImagesWanted` — the collections its snapshot made).
 * Only names this product could have made.
 *
 * @param {unknown} wanted
 * @returns {string[]}
 */
function preImageNames(wanted) {
  if (!Array.isArray(wanted)) return [];
  return [...new Set(wanted.filter((name) => typeof name === 'string' && /^[a-z][a-z0-9_]{0,63}$/.test(name)))];
}

module.exports = { BRANCH_PUSHED, NO_BRANCH, isBranch, branchProblems, branchApiEnv, preImageNames };
