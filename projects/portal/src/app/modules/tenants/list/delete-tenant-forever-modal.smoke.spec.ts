import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DeleteForeverPreview } from '../data-access/tenants.models';
import { DeleteTenantForeverModal } from './delete-tenant-forever-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ID = '0123456789abcdef01234567';

function render() {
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
      { provide: DIALOG_DATA, useValue: { tenantId: ID, code: 'alnoor', name: { ar: 'النور', en: 'Al Noor' } } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const fixture = TestBed.createComponent(DeleteTenantForeverModal);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController) };
}

type Modal = {
  confirmCode: { setValue(value: string): void };
  ready(): boolean;
  collections(): { name: string; count: number }[];
};

const PREVIEW: DeleteForeverPreview = {
  code: 'alnoor',
  hosting: 'offline',
  deleted: true,
  records: { users: 2, patients: 120, visits: 340 },
  total: 462,
  paidInvoices: 1,
  licencesInUse: 1,
  lastSeenAt: '2026-11-20T10:00:00.000Z',
  sitePublished: true,
};

describe('the delete-a-customer-for-good modal', () => {
  it('renders, and reads what the delete would take before anything else', () => {
    const { fixture, http } = render();
    expect(fixture.nativeElement.querySelector('sa-control')).not.toBeNull();
    const request = http.expectOne((req) => req.url.endsWith(`tenants/${ID}/delete-forever`));
    expect(request.request.method).toBe('GET');
  });

  it('shows the records largest first and each second look — paid invoices, a licence in use, a page online', async () => {
    const { fixture, http } = render();
    http.expectOne((req) => req.url.endsWith(`tenants/${ID}/delete-forever`)).flush(PREVIEW);
    fixture.detectChanges();
    await fixture.whenStable();
    const el: HTMLElement = fixture.nativeElement;
    expect(el.querySelector('[data-preview]')).not.toBeNull();
    expect(el.querySelector('[data-paid]')).not.toBeNull();
    expect(el.querySelector('[data-licence]')).not.toBeNull();
    expect(el.querySelector('[data-site]')).not.toBeNull();
    const modal = fixture.componentInstance as unknown as Modal;
    expect(modal.collections().map((row) => row.name)).toEqual(['visits', 'patients', 'users']);
  });

  it('arms only once the preview is in and the customer code is typed', () => {
    const { fixture, http } = render();
    const modal = fixture.componentInstance as unknown as Modal;
    modal.confirmCode.setValue('alnoor');
    expect(modal.ready()).toBe(false);
    http.expectOne((req) => req.url.endsWith(`tenants/${ID}/delete-forever`)).flush(PREVIEW);
    expect(modal.ready()).toBe(true);
    modal.confirmCode.setValue('alnoo');
    expect(modal.ready()).toBe(false);
    modal.confirmCode.setValue(' ALNOOR ');
    expect(modal.ready()).toBe(true);
  });

  it('says so when the preview cannot be read, and stays disarmed', () => {
    const { fixture, http } = render();
    http.expectOne((req) => req.url.endsWith(`tenants/${ID}/delete-forever`)).flush('no', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as Modal;
    modal.confirmCode.setValue('alnoor');
    expect(fixture.nativeElement.querySelector('[data-preview-failed]')).not.toBeNull();
    expect(modal.ready()).toBe(false);
  });
});
