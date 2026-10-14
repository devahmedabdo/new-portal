import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { WhatsappApi } from './whatsapp.api';

/**
 * Every endpoint of the `/whatsapp` module, by method and path — the contract
 * of `whatsapp.controller.ts`. A path typo here is a 404 that reads, on screen,
 * like WhatsApp being down.
 */
function setup() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
  });
  return { api: TestBed.inject(WhatsappApi), http: TestBed.inject(HttpTestingController) };
}

function path(url: string): string {
  return new URL(url, 'http://x').pathname;
}

describe('WhatsappApi', () => {
  it('addresses each endpoint with the controller’s method and path', () => {
    const { api, http } = setup();

    const calls: [() => unknown, string, string][] = [
      [() => api.status().subscribe(), 'GET', '/whatsapp/status'],
      [() => api.connect().subscribe(), 'POST', '/whatsapp/connect'],
      [() => api.pairingCode('010').subscribe(), 'POST', '/whatsapp/pairing-code'],
      [() => api.logout().subscribe(), 'POST', '/whatsapp/logout'],
      [() => api.updateSettings({ enabled: false }).subscribe(), 'PATCH', '/whatsapp/settings'],
      [() => api.sendTest('010').subscribe(), 'POST', '/whatsapp/test'],
      [() => api.sendResult('v1', {}).subscribe(), 'POST', '/whatsapp/visits/v1/send-result'],
      [() => api.visitMessages('v1').subscribe(), 'GET', '/whatsapp/visits/v1/messages'],
      [() => api.list({ page: 1 }).subscribe(), 'GET', '/whatsapp/messages'],
      [() => api.get('m1').subscribe(), 'GET', '/whatsapp/messages/m1'],
    ];

    for (const [call, method, expected] of calls) {
      call();
      const request = http.expectOne((req) => path(req.url) === expected);
      expect(request.request.method, expected).toBe(method);
      request.flush({});
    }
    http.verify();
  });

  it('sends the phone as JSON on a pairing code and a test', () => {
    const { api, http } = setup();
    api.pairingCode('01001234567').subscribe();
    expect(http.expectOne((req) => req.url.endsWith('/pairing-code')).request.body).toEqual({
      phone: '01001234567',
    });
    api.sendTest('01001234567').subscribe();
    expect(http.expectOne((req) => req.url.endsWith('/test')).request.body).toEqual({
      phone: '01001234567',
    });
  });

  it('sends a result as multipart with no Content-Type of its own', () => {
    const { api, http } = setup();
    api
      .sendResult('v1', { file: new Blob(['%PDF'], { type: 'application/pdf' }), fileName: 'V-1.pdf' })
      .subscribe();
    const request = http.expectOne((req) => req.url.endsWith('/send-result'));
    expect(request.request.body).toBeInstanceOf(FormData);
    // The browser writes the boundary; a hand-set type makes the parts unreadable.
    expect(request.request.headers.has('Content-Type')).toBe(false);
  });

  it('reads the log as a page', () => {
    const { api, http } = setup();
    let total = -1;
    api.list({ page: 1 }).subscribe((page) => (total = page.items.length));
    http
      .expectOne((req) => path(req.url) === '/whatsapp/messages')
      .flush({
        data: [{ _id: 'm1', kind: 'result', phone: '010', deliveryStatus: 'sent' }],
        pagination: { total: 1, page: 1, limit: 20, pages: 1 },
      });
    expect(total).toBe(1);
  });
});
