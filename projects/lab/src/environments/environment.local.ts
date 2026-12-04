import { AppEnvironment } from './environment.type';

/**
 * `ng serve lab --configuration local`: the screens as you edit them, against
 * the lab API run from source on port 5010 of the same host
 * (`PORT=5010 node dist/apps/lab/apps/lab/src/main` in the backend).
 *
 * Port 5010 and not 5000: on a PC with the desktop app's laboratory server
 * installed, 5000 is that server — the released code, which answers the desktop
 * window only. The host is the page's own, so a phone or another PC on the LAN
 * opening http://<this PC>:4200 reaches the API on this PC too.
 */
const hostname = typeof location !== 'undefined' ? location.hostname : 'localhost';
const api = `http://${hostname}:5010`;

export const environment: AppEnvironment = {
  production: false,
  apiUrl: api,
  socketUrl: api,
  apiDomainTemplate: api,
  apiBasePath: '',
  useMocks: false,
  reverb: {
    key: 'd73cowhpxzah0osxdenl',
    host: hostname,
    port: 80,
    scheme: 'http',
    path: '/ws',
  },
};
