import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { FeaturesService } from '../../core/system/features.service';
import { LicenseApi, LicenseStatus, RefreshResult } from './data-access/license.api';
import { LicensePage, refreshView } from './license-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const VALID: LicenseStatus = {
  state: 'valid',
  daysRemaining: 120,
  installation: 'abc123',
  license: {
    licenseId: 'l-1',
    laboratory: { id: 'a'.repeat(24), code: 'alnoor', name: 'Al Noor' },
    edition: 'offline-host',
    expiresAt: '2027-10-01T23:59:59.999Z',
    graceDays: 14,
    features: 'all',
    limits: { maxDevices: 5 },
  },
};

function render(status: LicenseStatus, api: Partial<LicenseApi> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      {
        provide: LicenseApi,
        useValue: {
          status: () => of(status),
          activationRequest: () => of({}),
          install: () => of(status),
          refresh: () => of({ outcome: 'current', status } satisfies RefreshResult),
          ...api,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(LicensePage);
  fixture.detectChanges();
  TestBed.inject(HttpTestingController);
  return fixture;
}

describe('LicensePage', () => {
  it('renders a licensed laboratory: its state, laboratory and edition', () => {
    const text = render(VALID).nativeElement.textContent as string;
    expect(text).toContain('lis.license.states.valid');
    expect(text).toContain('lis.license.explain.usable');
    expect(text).toContain('Al Noor (alnoor)');
    expect(text).toContain('lis.license.editions.offline-host');
  });

  it('says Space Link’s own state: until its day, included with no end, or not included (2026-12-04)', () => {
    const cell = (status: LicenseStatus) => (render(status).nativeElement.querySelector('[data-license-link]') as HTMLElement).textContent?.trim();
    const ahead = new Date(Date.now() + 90 * 86400_000).toISOString();
    expect(cell({ ...VALID, license: { ...VALID.license!, featureEnds: { 'integrations.link': ahead } } })).toBe('lis.license.link.until');
    expect(cell(VALID)).toBe('lis.license.link.included');
    // Not included, or past its day: the server leaves it out of the features it grants.
    expect(cell({ ...VALID, license: { ...VALID.license!, features: ['labs.core'], featureEnds: { 'integrations.link': '2026-01-01T00:00:00.000Z' } } })).toBe('lis.license.link.none');
    expect(cell({ ...VALID, license: { ...VALID.license!, features: ['labs.core'] } })).toBe('lis.license.link.none');
  });

  it('renders an unlicensed laboratory as read-only, with the way to renew', () => {
    const text = render({ ...VALID, state: 'missing', license: null }).nativeElement.textContent as string;
    expect(text).toContain('lis.license.states.missing');
    expect(text).toContain('lis.license.explain.readOnly');
    expect(text).toContain('lis.license.renew.download');
    expect(text).toContain('lis.license.renew.install');
  });

  it('says why a licence file was refused, from the server’s 422', async () => {
    const fixture = render(VALID, {
      install: () => throwError(() => new ApiValidationError('refused', { license: ['other-installation'] })),
    });
    const input = fixture.nativeElement.querySelector('input[type=file]') as HTMLInputElement;
    const file = new File(['{"payload":{}}'], 'licence.slic');
    Object.defineProperty(input, 'files', { value: [file] });
    input.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('lis.license.refused.other-installation');
  });

  it('takes a newer licence from the platform, shows what changed, and reloads the plan’s features', () => {
    const newer: LicenseStatus = { ...VALID, license: { ...VALID.license!, licenseId: 'l-2', features: ['labs.core', 'integrations.whatsapp'] } };
    const fixture = render({ ...VALID, license: { ...VALID.license!, features: ['labs.core'] } }, {
      refresh: () => of({ outcome: 'updated', status: newer } satisfies RefreshResult),
    });
    const features = TestBed.inject(FeaturesService);
    let reloaded = 0;
    features.reset = () => undefined;
    features.load = () => void reloaded++;
    expect(fixture.nativeElement.querySelector('[data-license-update]')).not.toBeNull();
    (fixture.nativeElement.querySelector('[data-check-update] button') ?? fixture.nativeElement.querySelector('[data-check-update]')).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-update-result]').textContent).toContain('lis.license.update.results.updated');
    expect(fixture.nativeElement.textContent).toContain('lis.license.someFeatures');
    expect(reloaded).toBe(1);
  });

  it('cancels the licence on this PC only once the laboratory code is typed, and shows it read-only after', () => {
    const released: LicenseStatus = { ...VALID, state: 'released', releasedAt: '2026-11-29T12:00:00.000Z' };
    const calls: string[] = [];
    const fixture = render(VALID, { release: (code: string) => (calls.push(code), of({ outcome: 'released' as const, status: released })) });
    const features = TestBed.inject(FeaturesService);
    features.reset = () => undefined;
    features.load = () => undefined;
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-license-release]')).not.toBeNull();
    const page = fixture.componentInstance as unknown as { releaseCode: string; release(): void; releaseReady(): boolean };
    page.releaseCode = 'wrong';
    expect(page.releaseReady()).toBe(false);
    page.release();
    expect(calls).toEqual([]);
    page.releaseCode = ' ALNOOR ';
    expect(page.releaseReady()).toBe(true);
    page.release();
    fixture.detectChanges();
    expect(calls).toEqual(['ALNOOR']);
    expect(el.querySelector('[data-license-release]')).toBeNull();
    expect(el.querySelector('[data-license-released]')).not.toBeNull();
  });

  it('says a cancel needs the internet when the PC is offline, and changes nothing', () => {
    const fixture = render(VALID, { release: () => of({ outcome: 'failed' as const, reason: 'unreachable', status: VALID }) });
    const page = fixture.componentInstance as unknown as { releaseCode: string; release(): void };
    page.releaseCode = 'alnoor';
    page.release();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-release-failed]')?.textContent).toContain('lis.license.release.failed.unreachable');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-license-release]')).not.toBeNull();
  });

  it('says the platform could not be reached, without reloading anything', () => {
    const fixture = render(VALID, {
      refresh: () => of({ outcome: 'failed', reason: 'unreachable', message: 'fetch failed', status: VALID } satisfies RefreshResult),
    });
    const features = TestBed.inject(FeaturesService);
    let reloaded = 0;
    features.load = () => void reloaded++;
    (fixture.nativeElement.querySelector('[data-check-update] button') ?? fixture.nativeElement.querySelector('[data-check-update]')).click();
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-update-result]').textContent).toContain('lis.license.update.failed.unreachable');
    expect(reloaded).toBe(0);
  });
});

describe('refreshView', () => {
  it('words every outcome, and a licence the platform sent but this server refused', () => {
    const status = VALID;
    expect(refreshView({ outcome: 'current', status })).toEqual({ color: 'neutral', keys: ['lis.license.update.results.current'] });
    expect(refreshView({ outcome: 'none', status }).keys).toEqual(['lis.license.update.results.none']);
    expect(refreshView({ outcome: 'failed', reason: 'moved', status })).toEqual({ color: 'error', keys: ['lis.license.update.failed.moved'] });
    expect(refreshView({ outcome: 'failed', reason: 'expired', status })).toEqual({
      color: 'error',
      keys: ['lis.license.update.failed.licence', 'lis.license.refused.expired'],
    });
  });
});
