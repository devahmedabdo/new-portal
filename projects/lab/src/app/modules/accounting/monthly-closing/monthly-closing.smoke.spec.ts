import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CommissionPaymentModal } from './commission-payment-modal';
import { CommissionLine, MonthlyClosingMonth, leftFor, shiftMonth } from './data-access/monthly-closing.models';
import { MonthlyClosingPage } from './monthly-closing-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(extra: unknown[] = [], granted: (key: string) => boolean = () => true): void {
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
      { provide: PermissionsService, useValue: { has: granted, hasAny: () => true, hasAll: () => true } },
      ...extra,
    ] as never[],
  });
}

async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
  await fixture.whenStable();
  fixture.detectChanges();
}

const SAMI: CommissionLine = {
  doctor: { _id: 'd1', name: 'Dr. Sami', status: 'active' },
  assistantName: 'Mona',
  visits: 40,
  billed: 16000,
  doctorEarned: 480,
  doctorPaid: 480,
  doctorRemaining: 0,
  assistantEarned: 400,
  assistantPaid: 0,
  assistantRemaining: 400,
  payments: 1,
};
const HANY: CommissionLine = {
  doctor: { _id: 'd2', name: 'Dr. Hany', status: 'deleted' },
  assistantName: null,
  visits: 3,
  billed: 900,
  doctorEarned: 27,
  doctorPaid: 40,
  doctorRemaining: -13,
  assistantEarned: 0,
  assistantPaid: 0,
  assistantRemaining: 0,
  payments: 1,
};

function month(overrides: Partial<MonthlyClosingMonth> = {}): MonthlyClosingMonth {
  return {
    month: '2026-11',
    tz: 'Africa/Cairo',
    from: '2026-10-31T22:00:00.000Z',
    to: '2026-11-30T22:00:00.000Z',
    status: 'open',
    over: true,
    canClose: true,
    closedAt: null,
    closedBy: null,
    figures: {
      visits: 412, tests: 1290, subtotal: 98000, discount: 4200, netBilled: 93800, tax: 0, total: 93800,
      insurance: 6000, pending: 3100, cash: 70000, card: 9000, bankTransfer: 2500, insurancePayments: 4000,
      collected: 85500, expenses: 31000, commissionPayments: 2500, otherExpenses: 28500,
      doctorsCommission: 2814, assistantsCommission: 960, profit: 61526, netCollected: 54500,
    },
    commissions: {
      rows: [SAMI, HANY],
      totals: {
        doctors: 2, visits: 43, billed: 16900, doctorEarned: 507, doctorPaid: 520, doctorRemaining: -13,
        assistantEarned: 400, assistantPaid: 0, assistantRemaining: 400, owed: 400,
      },
    },
    ...overrides,
  };
}

describe('the months', () => {
  it('step across a year either way', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-11', -13)).toBe('2025-10');
  });

  it('pay only what is left — an overpayment leaves nothing to pay', () => {
    expect(leftFor(SAMI, 'assistant')).toBe(400);
    expect(leftFor(SAMI, 'doctor')).toBe(0);
    expect(leftFor(HANY, 'doctor')).toBe(0);
  });
});

describe('the monthly closing page', () => {
  it('draws the month, its profit and every doctor’s commissions, assistants included', async () => {
    configure();
    const fixture = TestBed.createComponent(MonthlyClosingPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const request = http.expectOne((req) => req.url.includes('monthly-closing?month='));
    expect(request.request.url).toMatch(/month=\d{4}-\d{2}&tz=/);
    request.flush(month());
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-closing-status]')?.textContent).toContain('lis.monthlyClosing.status.open');
    expect(host.querySelector('[data-close-month]')).not.toBeNull();
    expect(host.querySelector('[data-month-profit]')?.textContent).toContain('61,526');
    expect(host.querySelectorAll('[data-commission-row]')).toHaveLength(2);
    expect(host.querySelector('[data-commission-assistant]')?.textContent).toContain('Mona');
    expect(host.querySelector('[data-commissions-owed]')).not.toBeNull();
    // The assistant still owed gets a payment; the doctor paid in full gets the list of what was paid.
    expect(host.querySelector('[data-pay="assistant"]')).not.toBeNull();
    expect(host.querySelectorAll('[data-pay="doctor"]')).toHaveLength(2);
    // Paid in excess is shown, never hidden.
    expect(host.querySelector('[data-overpaid]')).not.toBeNull();
    expect(host.querySelector('[data-commission-totals]')).not.toBeNull();
  });

  it('offers no close on a closed month nor on one not over, and no payment without both grants', async () => {
    configure([], (key) => key !== 'expenses:create');
    const fixture = TestBed.createComponent(MonthlyClosingPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.includes('monthly-closing?month=')).flush(
      month({ status: 'open', over: false, canClose: false }),
    );
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-close-month]')).toBeNull();
    expect(host.querySelector('[data-month-not-over]')).not.toBeNull();
    expect(host.querySelector('[data-pay]')).toBeNull();
  });

  it('says so when the month has no commissions', async () => {
    configure();
    const fixture = TestBed.createComponent(MonthlyClosingPage);
    fixture.detectChanges();
    const empty = month({ status: 'closed', canClose: false, closedAt: '2026-12-01T08:00:00.000Z' });
    empty.commissions = { rows: [], totals: { ...empty.commissions.totals, doctors: 0, owed: 0 } };
    TestBed.inject(HttpTestingController).expectOne((req) => req.url.includes('monthly-closing?month=')).flush(empty);
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-no-commissions]')).not.toBeNull();
    expect(host.querySelector('[data-closed-by]')).not.toBeNull();
    expect(host.querySelector('[data-close-month]')).toBeNull();
  });
});

describe('paying a commission', () => {
  function open(line: CommissionLine, party: 'doctor' | 'assistant') {
    configure([
      { provide: DIALOG_DATA, useValue: { month: '2026-11', tz: 'Africa/Cairo', line, party } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: () => undefined, closed: EMPTY },
      },
    ]);
    const fixture = TestBed.createComponent(CommissionPaymentModal);
    fixture.detectChanges();
    return fixture;
  }

  it('offers what is left, and sends the month, the doctor and the party', async () => {
    const fixture = open(SAMI, 'assistant');
    const http = TestBed.inject(HttpTestingController);
    const list = http.expectOne((req) => req.url.includes('monthly-closing/payments?'));
    expect(list.request.url).toContain('doctor=d1');
    expect(list.request.url).toContain('party=assistant');
    list.flush([]);
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-commission-left]')?.textContent).toContain('400');
    expect(host.querySelector('[data-commission-pay]')).not.toBeNull();
    expect(host.querySelector('[data-no-payments]')).not.toBeNull();

    (fixture.componentInstance as unknown as { pay(): void }).pay();
    const pay = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('monthly-closing/payments'));
    expect(pay.request.body).toMatchObject({ month: '2026-11', doctor: 'd1', party: 'assistant', amount: 400, method: 'cash' });
    pay.flush({ payment: {}, line: { ...SAMI, assistantPaid: 400, assistantRemaining: 0 }, month: month() });
    http.expectOne((req) => req.url.includes('monthly-closing/payments?')).flush([]);
    await settle(fixture);

    // Nothing left: no payment form any more.
    expect(host.querySelector('[data-commission-pay]')).toBeNull();
  });

  it('offers no payment where nothing is left', async () => {
    const fixture = open(HANY, 'doctor');
    TestBed.inject(HttpTestingController).expectOne((req) => req.url.includes('monthly-closing/payments?')).flush([]);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-commission-pay]')).toBeNull();
  });
});
