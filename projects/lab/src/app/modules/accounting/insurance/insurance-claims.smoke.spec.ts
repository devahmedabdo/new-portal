import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CLAIM_NEXT_STATUSES } from '../../../core/models/lis.enums';
import { ClaimStatusModal } from './claim-status-modal';
import { InsuranceClaimsPage } from './insurance-claims-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(extra: unknown[] = []): void {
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
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...extra,
    ] as never[],
  });
}

/**
 * The claims list. A claim is raised by the server with an insured visit's
 * invoice, for the insurer's share — so the row says which claim, for which
 * visit, from which company, how much, and where it stands.
 */
describe('the insurance claims page', () => {
  it('lists a raised claim with its own code and the visit it bills', async () => {
    configure();
    const fixture = TestBed.createComponent(InsuranceClaimsPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => /insurance-claims(\?|$)/.test(req.url))) {
      request.flush({
        data: [
          {
            _id: 'c1',
            code: 'CLM-00001',
            visit: { _id: 'v1', code: 'V-00061' },
            invoice: { _id: 'i1', code: 'INV-00060', total: 12.7 },
            insuranceCompany: { _id: 'ic1', name: 'Misr Insurance', code: 'INS-00001' },
            patient: { _id: 'p1', name: 'Sara Ali', code: 'P-00001' },
            amount: 6.35,
            status: 'pending',
            createdAt: '2026-09-30T10:00:00.000Z',
          },
        ],
        pagination: { page: 1, per: 20, total: 1 },
      });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('CLM-00001');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-claim-visit]')?.textContent).toContain('V-00061');
    expect(text).toContain('Misr Insurance');
    expect(text).toContain('Sara Ali');
    expect(text).toContain('6.35');
  });

  it('offers no status change on a paid claim, which has no step after it', async () => {
    configure();
    const fixture = TestBed.createComponent(InsuranceClaimsPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const row = (code: string, status: string) => ({ _id: code, code, amount: 1, status, createdAt: '2026-09-30T10:00:00.000Z' });
    for (const request of http.match((req) => /insurance-claims(\?|$)/.test(req.url))) {
      request.flush({ data: [row('CLM-1', 'pending'), row('CLM-2', 'paid')], pagination: { page: 1, per: 20, total: 2 } });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const rows = [...(fixture.nativeElement as HTMLElement).querySelectorAll('tbody tr')];
    const pending = rows.find((r) => r.textContent?.includes('CLM-1'));
    const paid = rows.find((r) => r.textContent?.includes('CLM-2'));
    expect(pending?.querySelector('sa-btn')).not.toBeNull();
    expect(paid?.querySelector('sa-btn')).toBeNull();
  });
});

/**
 * The status dialog offers the steps the SERVER takes from where the claim is, and no
 * other (`CLAIM_NEXT_STATUSES`, mirroring `validTransitions`). It used to offer all five,
 * so «approved» on a pending claim was a pick the save refused.
 */
describe('the claim status dialog', () => {
  function open(status: string) {
    configure([
      { provide: DIALOG_DATA, useValue: { claim: { _id: 'c1', code: 'CLM-1', amount: 1, status } } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close: () => undefined, closed: EMPTY },
      },
    ]);
    const fixture = TestBed.createComponent(ClaimStatusModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as {
      statuses: readonly string[];
      form: { getRawValue(): { status: string } };
    };
    return { fixture, modal };
  }

  it('moves a pending claim to submitted only, picked already', () => {
    const { fixture, modal } = open('pending');
    expect(modal.statuses).toEqual(['submitted']);
    expect(modal.form.getRawValue().status).toBe('submitted');
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-claim-current]')).not.toBeNull();
  });

  it('asks which way a submitted claim went', () => {
    const { modal } = open('submitted');
    expect(modal.statuses).toEqual(['approved', 'rejected']);
    expect(modal.form.getRawValue().status).toBe('');
  });

  it('mirrors every step the server allows', () => {
    expect(CLAIM_NEXT_STATUSES).toEqual({
      pending: ['submitted'],
      submitted: ['approved', 'rejected'],
      approved: ['paid'],
      rejected: ['submitted'],
      paid: [],
    });
  });
});
