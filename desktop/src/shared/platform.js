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

module.exports = { PLATFORM_API, platformApi };
