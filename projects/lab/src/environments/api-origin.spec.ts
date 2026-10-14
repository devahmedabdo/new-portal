import { describe, expect, it } from 'vitest';

import { apiOrigin } from './api-origin';

const page = (url: string) => {
  const { protocol, host, hostname } = new URL(url);
  return { protocol, host, hostname };
};

describe('where the lab app finds its API', () => {
  it('in the cloud: /api on the same origin — unchanged by keeping the port, since 443 has none', () => {
    expect(apiOrigin(page('https://lab.spacea.dev/visits'))).toEqual({
      secure: true,
      hostname: 'lab.spacea.dev',
      api: 'https://lab.spacea.dev/api',
      socket: 'https://lab.spacea.dev',
    });
  });

  it("on a laboratory's own server: the same port, not 443", () => {
    const origin = apiOrigin(page('https://192.168.1.20:8443/'));
    expect(origin.api).toBe('https://192.168.1.20:8443/api');
    expect(origin.socket).toBe('https://192.168.1.20:8443');
  });

  it('over plain HTTP: port 5000 of the same host, whatever port the page is on', () => {
    expect(apiOrigin(page('http://127.0.0.1:4310/'))).toMatchObject({
      secure: false,
      api: 'http://127.0.0.1:5000',
      socket: 'http://127.0.0.1:5000',
    });
  });

  it('the socket never gets the /api path, which socket.io would read as a namespace', () => {
    expect(apiOrigin(page('https://lab.spacea.dev/')).socket).not.toContain('/api');
  });

  it('with no page at all (a server-side render, a worker): this machine', () => {
    expect(apiOrigin(undefined).api).toBe('http://localhost:5000');
  });
});
