import { AppEnvironment } from './environment.type';

/**
 * In development the API follows whatever host served the page: `ng serve
 * party --host 0.0.0.0` opened from a phone on the LAN must reach the API on
 * the machine that served it, not the phone's own `localhost`. Absolute rather
 * than proxied, because the socket needs an origin (see `environment.type.ts`).
 */
const host = typeof location !== 'undefined' ? location.hostname : 'localhost';

export const environment: AppEnvironment = {
  production: false,
  apiUrl: `http://${host}:5004`,
  socketUrl: `http://${host}:5004`,
};
