// @ts-check
'use strict';

/**
 * The platform's admin API — where the desktop app activates a laboratory and
 * looks for its own updates, and where a laboratory's server asks for its
 * newest licence. Shared by the shell (src/main) and the server (server/),
 * which both run it from the same release.
 */

/** The platform's admin API. A developer's copy may point elsewhere (`SPACE_LAB_PLATFORM_API`); a released one never does. */
const PLATFORM_API = 'https://portal.spacea.dev/api';

/**
 * @param {{ packaged: boolean, env?: NodeJS.ProcessEnv }} options
 *   `packaged`: a released app or server bundle — then the override is ignored,
 *   so nothing on a laboratory's PC can send it to another "platform".
 */
function platformApi({ packaged, env = process.env }) {
  const override = (env.SPACE_LAB_PLATFORM_API ?? '').trim().replace(/\/+$/, '');
  return !packaged && override ? override : PLATFORM_API;
}

/**
 * Space Link's relay (D38, backend `apps/link`): where a laboratory's server
 * dials out so phones and branches reach it at `https://<code>.link.spacea.dev`.
 * Its own host, so it can move to a server of its own by changing DNS alone.
 */
const LINK_RELAY = 'https://link.spacea.dev';
const LINK_DOMAIN = 'link.spacea.dev';

/** The relay. A developer's copy may point elsewhere (`SPACE_LINK_RELAY`); a released one never does. @param {{ packaged: boolean, env?: NodeJS.ProcessEnv }} options */
function linkRelay({ packaged, env = process.env }) {
  const override = (env.SPACE_LINK_RELAY ?? '').trim().replace(/\/+$/, '');
  return !packaged && override ? override : LINK_RELAY;
}

/** Where a laboratory is reached through Space Link: its code as the first label, or null when the code cannot be one. @param {string | null | undefined} code */
function linkAddress(code) {
  const label = String(code ?? '').trim().toLowerCase();
  return /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label) ? `https://${label}.${LINK_DOMAIN}` : null;
}

module.exports = { PLATFORM_API, platformApi, LINK_RELAY, LINK_DOMAIN, linkRelay, linkAddress };
