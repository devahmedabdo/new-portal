import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Provider, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { CACHE_CONFIG, CacheConfig, CacheService } from '@space/core-http';
import { describe, expect, it } from 'vitest';

import { appConfig } from '../../../app.config';
import { TenantService } from '../../../core/tenant/tenant.service';
import { PickerCatalogue, PickerTest, TEST_PICKER_CACHE } from './picker-catalogue';

const row = (n: number, updatedAt = '2026-10-01T00:00:00.000Z') => ({
  _id: `t${n}`,
  name: `Test ${n}`,
  code: `T-${n}`,
  sampleType: 'blood',
  turnaroundTime: 2,
  category: { _id: 'c1', name: 'Haematology' },
  updatedAt,
});

/** The stamp's answer: one row, and the count. */
const stamp = (total: number, updatedAt?: string) => ({
  data: total ? [row(total, updatedAt)] : [],
  pagination: { total, page: 1, limit: 1, pages: total },
});

function setup(lab = 'lab-a') {
  const serviceCode = signal<string | null>(lab);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: TenantService, useValue: { serviceCode } },
    ],
  });
  const catalogue = TestBed.inject(PickerCatalogue);
  const http = TestBed.inject(HttpTestingController);
  const requests = () => http.match((req) => req.url.includes('test-definitions'));

  /** Subscribes once and collects every list it is handed. */
  const read = () => {
    const seen: PickerTest[][] = [];
    let failed = false;
    catalogue.tests().subscribe({ next: (tests) => seen.push(tests), error: () => (failed = true) });
    return { seen, failed: () => failed };
  };
  return { catalogue, http, requests, read, serviceCode };
}

describe('the picker’s catalogue', () => {
  it('reads the stamp, then every page the count calls for, at once, and keeps each test once', () => {
    const { requests, read } = setup();
    const { seen } = read();

    const [first] = requests();
    expect(first.request.params.get('limit')).toBe('1');
    expect(first.request.params.get('sort')).toBe('-updatedAt');
    expect(first.request.params.get('status')).toBe('active');
    first.flush(stamp(250));

    const pages = requests();
    expect(pages.map((page) => page.request.params.get('page') ?? '1')).toEqual(['1', '2', '3']);
    expect(pages.every((page) => page.request.params.get('limit') === '100')).toBe(true);
    expect(pages.every((page) => page.request.params.get('status') === 'active')).toBe(true);

    pages[0].flush({ data: Array.from({ length: 100 }, (_, i) => row(i + 1)) });
    // A test added meanwhile pushed row 100 onto the second page as well.
    pages[1].flush({ data: Array.from({ length: 100 }, (_, i) => row(i + 100)) });
    pages[2].flush({ data: Array.from({ length: 51 }, (_, i) => row(i + 200)) });

    expect(seen).toHaveLength(1);
    expect(seen[0]).toHaveLength(250);
    expect(seen[0][0]).toEqual({
      _id: 't1',
      name: 'Test 1',
      code: 'T-1',
      sampleType: 'blood',
      turnaroundTime: 2,
      category: 'c1',
      clinicalQuestions: [],
    });
  });

  it('asks for one page of an empty catalogue, and hands back nothing rather than hanging', () => {
    const { requests, read } = setup();
    const { seen } = read();
    requests()[0].flush(stamp(0));
    const pages = requests();
    expect(pages).toHaveLength(1);
    pages[0].flush({ data: [] });
    expect(seen).toEqual([[]]);
  });

  it('hands back the kept tests at once, and reads nothing more while the stamp stands', () => {
    const { requests, read } = setup();
    read();
    requests()[0].flush(stamp(2));
    requests()[0].flush({ data: [row(1), row(2)] });

    const { seen } = read();
    expect(seen).toHaveLength(1);
    expect(seen[0].map((test) => test._id)).toEqual(['t1', 't2']);

    requests()[0].flush(stamp(2));
    expect(requests()).toHaveLength(0);
    expect(seen).toHaveLength(1);
  });

  it('reads it again when someone else changed it, the kept tests shown meanwhile', () => {
    const { requests, read } = setup();
    read();
    requests()[0].flush(stamp(2));
    requests()[0].flush({ data: [row(1), row(2)] });

    const { seen } = read();
    // Edited elsewhere: the same count, a newer change.
    requests()[0].flush(stamp(2, '2026-10-06T09:00:00.000Z'));
    requests()[0].flush({ data: [row(1), { ...row(2), name: 'Renamed' }] });

    expect(seen.map((tests) => tests.map((test) => test.name))).toEqual([
      ['Test 1', 'Test 2'],
      ['Test 1', 'Renamed'],
    ]);

    // And keeps the new stamp: the next picker reads nothing again.
    read();
    requests()[0].flush(stamp(2, '2026-10-06T09:00:00.000Z'));
    expect(requests()).toHaveLength(0);
  });

  it('keeps showing the kept tests when the check fails, and fails when nothing was kept', () => {
    const { requests, read } = setup();
    const empty = read();
    requests()[0].flush('down', { status: 503, statusText: 'Unavailable' });
    expect(empty.failed()).toBe(true);

    read();
    requests()[0].flush(stamp(1));
    requests()[0].flush({ data: [row(1)] });

    const kept = read();
    requests()[0].flush('down', { status: 503, statusText: 'Unavailable' });
    expect(kept.failed()).toBe(false);
    expect(kept.seen).toHaveLength(1);
  });

  it('keeps each laboratory’s catalogue apart', () => {
    const { requests, read, serviceCode } = setup('lab-a');
    read();
    requests()[0].flush(stamp(1));
    requests()[0].flush({ data: [row(1)] });

    serviceCode.set('lab-b');
    const { seen } = read();
    expect(seen).toHaveLength(0);
    expect(requests()).toHaveLength(1);
  });

  it('is dropped by a write to a test, or by importing the platform catalogue — and by nothing else', () => {
    const providers = (appConfig.providers as unknown[]).flat(Infinity) as Provider[];
    const config = providers.find(
      (provider): provider is { provide: unknown; useValue: CacheConfig } =>
        typeof provider === 'object' && provider !== null && 'provide' in provider && provider.provide === CACHE_CONFIG,
    )?.useValue;
    expect(config?.api_urls[TEST_PICKER_CACHE]).toBeDefined();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: CACHE_CONFIG, useValue: config }] });
    const cache = TestBed.inject(CacheService);
    const keep = () => cache.set(TEST_PICKER_CACHE, { stamp: '1|', tests: [] }, 'lab-a');
    const api = 'http://localhost:5000/';

    for (const write of [
      'test-definitions',
      'test-definitions/6b0000000000000000000001',
      'test-definitions/6b0000000000000000000001/restore',
      'catalogue/import',
    ]) {
      keep();
      cache.invalidateFor(api + write);
      expect(cache.has(TEST_PICKER_CACHE, 'lab-a'), write).toBe(false);
    }

    keep();
    cache.invalidateFor(api + 'visits/6b0000000000000000000001/items');
    expect(cache.has(TEST_PICKER_CACHE, 'lab-a')).toBe(true);
  });
});
