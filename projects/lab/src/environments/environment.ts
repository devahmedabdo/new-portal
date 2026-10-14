import { AppEnvironment } from './environment.type';

/**
 * The tenant API, derived from the page that is being served.
 *
 * ## Nothing is hardcoded, because every hardcoded value here has been wrong
 *
 * This file said `http://localhost:5000`, which is correct on exactly one
 * machine: the server itself. Opened from a laboratory's own PC, `localhost` is
 * that PC, so every call and the notification socket went nowhere. A hardcoded
 * domain would work until the app was served from a second one and then fail
 * the same silent way.
 *
 * ## Both schemes are supported at once, on purpose
 *
 * Under TLS the API is proxied at a PATH (`/api`) so one certificate and one
 * origin cover everything. Over plain HTTP — before a certificate is issued, or
 * on a LAN address — the API is addressed on its own port instead.
 *
 * `socketUrl` is not `apiUrl`: socket.io reads a path as a NAMESPACE, so
 * handing it `https://host/api` would make it join `/api/notifications`, which
 * does not exist. The socket takes the bare origin and the default
 * `/socket.io/` path, which nginx proxies with the upgrade headers.
 *
 * ## One origin serves every laboratory
 *
 * The tenant is resolved from the `serviceCode` typed at login, not from the
 * host — so there are no per-tenant subdomains to build. `apiDomainTemplate`
 * and `apiBasePath` are the remains of a design where there were; nothing
 * routes a request through them, and they are kept only because
 * `TenantService` still exposes them.
 */
const secure = typeof location !== 'undefined' && location.protocol === 'https:';
const host = typeof location !== 'undefined' ? location.hostname : 'localhost';
const origin = secure ? `https://${host}` : `http://${host}:5000`;

export const environment: AppEnvironment = {
  production: true,
  apiUrl: secure ? `${origin}/api` : origin,
  socketUrl: origin,
  apiDomainTemplate: origin,
  apiBasePath: secure ? '/api' : '',
  useMocks: false,
  reverb: {
    key: 'd73cowhpxzah0osxdenl',
    host,
    port: secure ? 443 : 80,
    scheme: secure ? 'https' : 'http',
    path: '/ws',
  },
};
