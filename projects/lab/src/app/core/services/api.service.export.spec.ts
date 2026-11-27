import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ApiService } from './api.service';

/**
 * Queueing an export says which clock the workbook is for: Excel has no time
 * zones, so the worker writes each date as THIS zone reads it. Without the
 * header a visit at 22:39 in Cairo came out 20:39, and after midnight on the day before.
 */
describe('ApiService.export', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('sends the browser’s time zone as x-time-zone, with the list’s own query', () => {
    TestBed.inject(ApiService).export('visits', { page: 1, limit: 20, search: 'منى' }, '', {}).subscribe();
    const req = http.expectOne((r) => r.url.endsWith('/visits/export'));
    expect(req.request.method).toBe('POST');
    expect(req.request.headers.get('x-time-zone')).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(req.request.params.get('search')).toBe('منى');
    req.flush({ jobId: '7' });
  });
});
