import { AppEnvironment } from './environment.type';

/**
 * Production: the API behind the same nginx as the app, at `/api`, and the
 * socket on the same origin's default `/socket.io/` path. Over plain HTTP (no
 * TLS yet) both go straight to the API's port. Read from the page rather than
 * hardcoded, so one build serves whichever host and scheme it is opened on —
 * an https page calling an http API would be blocked as mixed content.
 */
const secure = typeof location !== 'undefined' && location.protocol === 'https:';
const host = typeof location !== 'undefined' ? location.hostname : 'localhost';

export const environment: AppEnvironment = {
  production: true,
  apiUrl: secure ? `https://${host}/api` : `http://${host}:5004`,
  socketUrl: secure ? `https://${host}` : `http://${host}:5004`,
};
