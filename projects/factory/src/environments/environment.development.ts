import { AppEnvironment } from './environment.type';

/**
 * In development the ERP origin follows whatever host served the page, instead
 * of being pinned to `localhost`.
 *
 * `ng serve factory --host 0.0.0.0` is meant to be opened from a phone or a
 * second machine on the LAN, and on that device `localhost` is the device
 * itself — every call would hit nothing. The port stays fixed at 5002 because
 * the dev server and the ERP run side by side on the same machine.
 *
 * Kept ABSOLUTE rather than proxied through the dev server: the notification
 * centre hands this value to socket.io's `io()`, which reads a path-only string
 * as a NAMESPACE on the current origin rather than as a base URL, so
 * `/api/erp-notifications` would silently connect to the wrong namespace.
 *
 * The ERP already listens on all interfaces and reflects any origin
 * (`enableCors({ origin: true })`), so nothing is needed on the server side.
 */
const host =
  typeof location !== 'undefined' ? location.hostname : 'localhost';

export const environment: AppEnvironment = {
  production: false,
  apiUrl: `http://${host}:5002`,
  // `ng serve` is plain HTTP, so the socket goes straight to the API port — the
  // same value. Under TLS in production the two differ, because the API is
  // proxied at a path there and socket.io reads a path as a namespace. See
  // `environment.ts`.
  socketUrl: `http://${host}:5002`,
};
