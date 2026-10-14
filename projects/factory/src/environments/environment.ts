import { AppEnvironment } from './environment.type';

/**
 * The ERP endpoints, derived from the page that is being served.
 *
 * ## Nothing is hardcoded, because every hardcoded value here has been wrong
 *
 * This file once said `http://localhost:5002`, which is correct on exactly one
 * machine: the server itself. Opened from any PC on the factory floor,
 * `localhost` is that PC, so every call and the notification socket went
 * nowhere. A hardcoded IP would work until the server's address changed, and
 * then fail the same silent way.
 *
 * ## Both schemes are supported at once, on purpose
 *
 * The server answers on 80 and on 443. The TLS certificate is self-signed —
 * there is no domain to get a real one for — so a browser that refuses it, as
 * some mobile browsers do outright, still has a working plain-HTTP route. A
 * build pinned to one scheme would strand whoever cannot use it.
 *
 * Reading `location.protocol` is what makes one build serve both. It also
 * avoids the failure that makes HTTPS look broken: an `https://` page calling
 * an `http://` API is blocked as mixed content, silently and completely, and
 * the socket dies with it.
 *
 * ## Why `socketUrl` is not just `apiUrl`
 *
 * Under TLS the API is proxied at a PATH (`/api`) so that one certificate and
 * one origin cover everything. socket.io reads a path as a NAMESPACE, so
 * handing it `https://host/api` would make it join `/api/erp-notifications`,
 * which does not exist. The socket therefore gets the bare origin and uses the
 * default `/socket.io/` path, which nginx proxies with the upgrade headers a
 * WebSocket needs.
 */
const secure = typeof location !== 'undefined' && location.protocol === 'https:';
const host = typeof location !== 'undefined' ? location.hostname : 'localhost';

export const environment: AppEnvironment = {
  production: true,
  apiUrl: secure ? `https://${host}/api` : `http://${host}:5002`,
  socketUrl: secure ? `https://${host}` : `http://${host}:5002`,
};
