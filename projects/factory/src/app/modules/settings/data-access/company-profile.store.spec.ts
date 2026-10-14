import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { HttpResponse } from '@angular/common/http';
import { Observable, Subject, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { CompanyProfileApi } from './company.api';
import { CompanyProfileStore } from './company-profile.store';
import { CompanyProfile } from './company.models';

/**
 * The letterhead is ready when `ensureLoaded()` says it is.
 *
 * Both assertions below correspond to a real bug that produced the same
 * user-visible symptom — a logo that printed on some jobs and not others.
 * Neither is visible in a screenshot, and neither throws.
 *
 * The print job is what makes this a contract rather than a nicety:
 * `printComponent` renders, ticks, and calls `window.print()` on the next
 * animation frame. Whatever this store has not finished by the time it resolves
 * is not on the paper.
 */

const PROFILE = {
  _id: 'c1',
  isSingleton: true,
  name: { ar: 'مصنع', en: 'Factory' },
  logo: { fileKey: 'k', fileName: 'l.png', fileMimeType: 'image/png', fileSize: 10 },
} as unknown as CompanyProfile;

/** A stand-in for the API whose logo download we control by hand. */
class FakeApi {
  readonly logo$ = new Subject<HttpResponse<Blob>>();
  currentCalls = 0;

  current(): Observable<CompanyProfile> {
    this.currentCalls++;
    return of(PROFILE);
  }

  downloadLogo(): Observable<HttpResponse<Blob>> {
    return this.logo$.asObservable();
  }
}

function setUp() {
  const api = new FakeApi();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: CompanyProfileApi, useValue: api },
    ],
  });
  return { api, store: TestBed.inject(CompanyProfileStore) };
}

/** A one-pixel PNG, so `createObjectURL` has something real to hold. */
const blob = () => new Blob([new Uint8Array([137, 80, 78, 71])], { type: 'image/png' });

const respondWithLogo = (api: FakeApi) => {
  api.logo$.next(new HttpResponse({ body: blob() }));
  api.logo$.complete();
};

describe('the letterhead is not ready until the logo is', () => {
  it('does NOT resolve while the logo is still downloading', async () => {
    const { api, store } = setUp();

    let resolved = false;
    store.ensureLoaded().subscribe(() => (resolved = true));
    await Promise.resolve();

    /*
     * The profile HAS arrived by now — the chain sets it in its first `tap`.
     * That is exactly why the early-return used to be wrong: a truthy profile
     * is not a ready letterhead.
     */
    expect(store.profile()).toBeTruthy();
    expect(resolved, 'resolved before the logo arrived').toBe(false);
  });

  it('resolves once the logo has arrived, with a url to paint', async () => {
    const { api, store } = setUp();

    let resolved = false;
    store.ensureLoaded().subscribe(() => (resolved = true));
    await Promise.resolve();
    respondWithLogo(api);
    // Two microtask turns: one for the response, one for the decode promise.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(resolved).toBe(true);
    expect(store.logoUrl()).toBeTruthy();
  });

  it('a SECOND caller during the download waits too', async () => {
    /*
     * The bug this pins. `ensureLoaded()` keyed its early return on
     * `profile()`, which is set before the logo is fetched — so a second print
     * fired while the first was still loading returned instantly with no logo,
     * and came out without a letterhead. Two prints in a row is ordinary.
     */
    const { api, store } = setUp();

    store.ensureLoaded().subscribe();
    await Promise.resolve();

    let secondResolved = false;
    store.ensureLoaded().subscribe(() => (secondResolved = true));
    await Promise.resolve();

    expect(secondResolved, 'second caller skipped the wait').toBe(false);

    respondWithLogo(api);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    expect(secondResolved).toBe(true);
    // And it shared the first call's request rather than making its own.
    expect(api.currentCalls).toBe(1);
  });

  it('a profile with NO logo resolves without waiting for one', async () => {
    const api = new FakeApi();
    vi.spyOn(api, 'current').mockReturnValue(
      of({ ...PROFILE, logo: null } as unknown as CompanyProfile),
    );
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: CompanyProfileApi, useValue: api },
      ],
    });
    const store = TestBed.inject(CompanyProfileStore);

    let resolved = false;
    store.ensureLoaded().subscribe(() => (resolved = true));
    await Promise.resolve();

    // A fresh installation has no logo, and must not hang the first print
    // waiting for one that will never come.
    expect(resolved).toBe(true);
    expect(store.logoUrl()).toBeNull();
  });

  it('invalidate() makes the next caller re-fetch', async () => {
    const { api, store } = setUp();
    store.ensureLoaded().subscribe();
    await Promise.resolve();
    respondWithLogo(api);
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();

    store.invalidate();
    expect(store.profile()).toBeNull();
    expect(store.logoUrl()).toBeNull();

    store.ensureLoaded().subscribe();
    await Promise.resolve();
    // Saving the profile must reach the letterhead, or it prints the old name
    // until the tab is reloaded.
    expect(api.currentCalls).toBe(2);
  });
});
