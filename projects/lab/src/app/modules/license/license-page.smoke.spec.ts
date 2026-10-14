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

import { LicenseApi, LicenseStatus } from './data-access/license.api';
import { LicensePage } from './license-page';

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
      { provide: LicenseApi, useValue: { status: () => of(status), activationRequest: () => of({}), install: () => of(status), ...api } },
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
});
