import { AppEnvironment } from './environment.type';

/**
 * The admin API, derived from the page that is being served.
 *
 * ## Nothing is hardcoded, because every hardcoded value here has been wrong
 *
 * This file said `http://localhost:5001`, which is correct on exactly one
 * machine: the server itself. Opened from anywhere else, `localhost` is that
 * visitor's own PC, so every call went nowhere. A hardcoded domain would work
 * until the portal was served from a second one — a staging host, an IP while
 * DNS is still moving — and then fail the same silent way.
 *
 * ## Both schemes are supported at once, on purpose
 *
 * Under TLS the API is proxied at a PATH (`/api`) so one certificate and one
 * origin cover the whole portal, which is also what keeps the session cookie
 * and CORS out of the picture entirely. Over plain HTTP — a deploy whose
 * certificate has not been issued yet, or a LAN address — there is no proxy to
 * rely on, so the API is addressed on its own port.
 *
 * The portal has ONE origin whatever tenant is being looked at: an admin
 * principal is global, and the tenant is a record it reads, not a host.
 */
const secure = typeof location !== 'undefined' && location.protocol === 'https:';
const host = typeof location !== 'undefined' ? location.hostname : 'localhost';

export const environment: AppEnvironment = {
  production: true,
  apiUrl: secure ? `https://${host}/api` : `http://${host}:5001`,
};
