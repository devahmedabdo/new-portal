/**
 * Where the API is, worked out from the address the page was opened at.
 *
 *   https://host[:port]  → the API at `/api` on the same origin, port included
 *   http://host[:port]   → the API on port 5000 of the same host
 *
 * The PORT is kept over HTTPS because one origin has to cover everything: the
 * cloud answers on 443, where `location.host` has no port and nothing changes,
 * but a laboratory's own server answers on another port, and an API looked up
 * on 443 there would be a different server — or none.
 *
 * `socket` is the bare origin, never `api`: socket.io reads a path as a
 * NAMESPACE, so `https://host/api` would make it join `/api/notifications`.
 */
export interface ApiOrigin {
  secure: boolean;
  /** The page's host name, without the port. */
  hostname: string;
  api: string;
  socket: string;
}

export function apiOrigin(page: Pick<Location, 'protocol' | 'host' | 'hostname'> | undefined): ApiOrigin {
  if (!page) {
    return { secure: false, hostname: 'localhost', api: 'http://localhost:5000', socket: 'http://localhost:5000' };
  }
  const secure = page.protocol === 'https:';
  const origin = secure ? `https://${page.host}` : `http://${page.hostname}:5000`;
  return { secure, hostname: page.hostname, api: secure ? `${origin}/api` : origin, socket: origin };
}
