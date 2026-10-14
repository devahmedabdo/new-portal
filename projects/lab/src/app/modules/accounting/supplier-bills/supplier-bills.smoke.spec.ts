import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { ConfirmService } from '@space/ui-modal';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { localDay } from '../data-access/accounting.models';
import { ExpenseFormModal } from '../expenses/expense-form-modal';
import { billBadge, billRemaining } from './data-access/supplier-bills.models';
import { SupplierBillDetailModal } from './supplier-bill-detail-modal';
import { SupplierBillFormModal, billPayload } from './supplier-bill-form-modal';
import { SupplierBillsDeletedPage } from './supplier-bills-deleted-page';
import { SupplierBillsPage } from './supplier-bills-page';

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
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...extra,
    ] as never[],
  });
}

function dialog(data: unknown, close: (result?: unknown) => void = () => undefined): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: data },
    {
      provide: DialogRef,
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    },
  ];
}

const NOUR = { _id: 's1', name: 'Al Nour Supplies', code: 'SUP-00001', isActive: true, status: 'active' };
const BILL = {
  _id: 'b1',
  code: 'BILL-00001',
  supplier: NOUR,
  billDate: '2026-09-01T00:00:00.000Z',
  dueDate: '2026-09-15T00:00:00.000Z',
  reference: 'INV-778',
  category: { _id: 'c1', name: 'Reagents', code: 'REAG' },
  amount: 1000,
  paidAmount: 400,
  billStatus: 'partially_paid',
  status: 'active',
};

async function settle(fixture: { whenStable(): Promise<unknown>; detectChanges(): void }) {
  await fixture.whenStable();
  fixture.detectChanges();
}

/** Every bill screen renders — a template mistake compiles and leaves a blank page or dialog. */
describe('the supplier bill screens render', () => {
  for (const [name, component] of [
    ['bills page', SupplierBillsPage],
    ['deleted bills', SupplierBillsDeletedPage],
  ] as const) {
    it(`renders the ${name}`, () => {
      configure();
      const fixture = TestBed.createComponent(component as Type<unknown>);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('renders the bill form for a new bill', () => {
    configure(dialog({ value: 'new' }));
    const fixture = TestBed.createComponent(SupplierBillFormModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-bill-supplier]')).not.toBeNull();
  });
});

describe('what is left on a bill', () => {
  it('is its amount less what was paid, never below nothing', () => {
    expect(billRemaining({ amount: 1000, paidAmount: 400 })).toBe(600);
    expect(billRemaining({ amount: 0.3, paidAmount: 0.1 + 0.2 })).toBe(0);
    expect(billRemaining({ amount: 100, paidAmount: 150 })).toBe(0);
  });

  it('wears overdue when it is past due with something left, and its status otherwise', () => {
    expect(billBadge({ ...BILL, billStatus: 'partially_paid' } as never, '2026-09-30').key).toBe('overdue');
    expect(billBadge({ ...BILL, paidAmount: 1000, billStatus: 'paid' } as never, '2026-09-30').key).toBe('paid');
    expect(billBadge({ ...BILL } as never, '2026-09-10').key).toBe('partially_paid');
  });
});

describe('the bills page', () => {
  it('says how much is owed, and to whom, from the server’s sums', async () => {
    configure();
    const fixture = TestBed.createComponent(SupplierBillsPage);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith('supplier-bills/outstanding')).flush({
      suppliers: [{ supplier: { _id: 's1', name: 'Al Nour Supplies' }, count: 2, billed: 1600, paid: 400, remaining: 1200, open: 2, overdue: 600, nextDue: null }],
      totals: { suppliers: 1, billed: 1600, paid: 400, remaining: 1200, overdue: 600, open: 2 },
    });
    for (const request of http.match((req) => /supplier-bills(\?|$)/.test(req.url))) {
      request.flush({ data: [BILL], pagination: { page: 1, per: 20, total: 1 } });
    }
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    // KPI cards across the top: owed, overdue, open bills, suppliers owed.
    expect(host.querySelectorAll('[data-bills-kpis] sa-kpi')).toHaveLength(4);
    expect(host.querySelector('[data-owed-total]')?.textContent).toContain('1,200');
    expect(host.querySelector('[data-owed-overdue]')?.textContent).toContain('600');
    expect(host.querySelector('[data-owed-supplier]')?.textContent).toContain('Al Nour Supplies');
    expect(host.querySelector('[data-bill-row-remaining]')?.textContent).toContain('600');
  });
});

/**
 * Cancelling a payment deletes its expense — the amount goes back onto the bill.
 * The confirm owns the request (it spins, and shows a refusal such as a closed
 * day), so the stand-in runs the action the way the real dialog does.
 */
describe('cancelling a payment', () => {
  it('asks, deletes the payment’s expense, then re-reads the bill and tells the page', async () => {
    let changes = 0;
    const asked: string[] = [];
    const confirm = {
      ask: async (options: { titleKey: string; action?: () => unknown }) => {
        asked.push(options.titleKey);
        const work = options.action?.();
        if (work && typeof (work as { subscribe?: unknown }).subscribe === 'function') {
          await new Promise((resolve, reject) => (work as import('rxjs').Observable<unknown>).subscribe({ complete: () => resolve(null), error: reject }));
        }
        return true;
      },
    };
    configure([...dialog({ billId: 'b1', onChange: () => changes++ }), { provide: ConfirmService, useValue: confirm }]);
    const fixture = TestBed.createComponent(SupplierBillDetailModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const PAYMENT = { _id: 'e1', code: 'EXP-00004', amount: 400, method: 'cash', expenseDate: '2026-09-05T00:00:00.000Z' };
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('supplier-bills/b1')).flush(BILL);
    http.expectOne((req) => req.url.endsWith('supplier-bills/b1/payments')).flush([PAYMENT]);
    await settle(fixture);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-payment-cancel] button')!.click();
    await Promise.resolve();
    expect(asked).toEqual(['lis.supplierBills.cancelPaymentTitle']);
    http.expectOne((req) => req.method === 'DELETE' && req.url.endsWith('expenses/e1')).flush({});
    await settle(fixture);

    expect(changes).toBe(1);
    // Re-read, not adjusted here: the server recounted the bill.
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('supplier-bills/b1')).flush({ ...BILL, paidAmount: 0, billStatus: 'unpaid' });
    http.expectOne((req) => req.url.endsWith('supplier-bills/b1/payments')).flush([]);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-bill-remaining]')?.textContent).toContain('1,000');
  });
});

/** The cards follow the money: a payment inside the dialog refreshes them at once. */
describe('a payment, recorded from the bill', () => {
  it('tells the page the moment money moves, so its totals refetch while the dialog is open', async () => {
    let changes = 0;
    configure(dialog({ billId: 'b1', onChange: () => changes++ }));
    const fixture = TestBed.createComponent(SupplierBillDetailModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const flush = () => {
      http.expectOne((req) => req.method === 'GET' && req.url.endsWith('supplier-bills/b1')).flush(BILL);
      http.expectOne((req) => req.url.endsWith('supplier-bills/b1/payments')).flush([]);
    };
    flush();
    await settle(fixture);

    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-pay-submit] button')!.click();
    expect(changes).toBe(0);
    http.expectOne((req) => req.method === 'POST' && req.url.endsWith('supplier-bills/b1/payments'))
      .flush({ bill: { ...BILL, paidAmount: 1000, billStatus: 'paid' }, payment: { _id: 'e2' } });
    await settle(fixture);
    expect(changes).toBe(1);
  });
});

describe('a bill, opened', () => {
  async function open(granted: (key: string) => boolean = () => true) {
    configure(dialog({ billId: 'b1' }), granted);
    const fixture = TestBed.createComponent(SupplierBillDetailModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const flushBill = (bill: object, payments: object[] = [{ _id: 'e1', code: 'EXP-00004', amount: 400, method: 'cash', expenseDate: '2026-09-05T00:00:00.000Z' }]) => {
      http.expectOne((req) => req.method === 'GET' && req.url.endsWith('supplier-bills/b1')).flush(bill);
      http.expectOne((req) => req.url.endsWith('supplier-bills/b1/payments')).flush(payments);
    };
    flushBill(BILL);
    await settle(fixture);
    return { fixture, http, flushBill, host: fixture.nativeElement as HTMLElement };
  }

  it('shows what it is for, what was paid, what is left, and its payments', async () => {
    const { host } = await open();
    expect(host.querySelector('[data-bill-remaining]')?.textContent).toContain('600');
    expect(host.querySelectorAll('[data-bill-payment]')).toHaveLength(1);
    expect(host.querySelector('[data-bill-pay]')).not.toBeNull();
  });

  it('pays what is left as an expense on the day, then re-reads the bill', async () => {
    const { fixture, http, flushBill, host } = await open();
    host.querySelector<HTMLButtonElement>('[data-pay-submit] button')!.click();

    const pay = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('supplier-bills/b1/payments'));
    // Seeded with what is left, dated today — the day the closing counts it under.
    expect(pay.request.body).toEqual({ amount: 600, method: 'cash', expenseDate: localDay() });
    pay.flush({ bill: { ...BILL, paidAmount: 1000, billStatus: 'paid' }, payment: { _id: 'e2' } });
    await settle(fixture);

    // The figures come back from the server, not from a sum made here.
    flushBill({ ...BILL, paidAmount: 1000, billStatus: 'paid' });
    await settle(fixture);
    expect(host.querySelector('[data-bill-remaining]')?.textContent).toContain('0');
    expect(host.querySelector('[data-bill-pay]')).toBeNull();
  });

  it('offers no payment without both grants a payment needs', async () => {
    const { host } = await open((key) => key !== 'expenses:create');
    expect(host.querySelector('[data-bill-pay]')).toBeNull();
  });
});

describe('the bill form', () => {
  it('sends days as the picker holds them, and clears an emptied due date with ""', () => {
    expect(
      billPayload({
        id: 'b1', supplier: 's1', billDate: '2026-09-01', dueDate: '', reference: ' INV-9 ', category: 'c1',
        branch: null, amount: 250, notes: '', code: '',
      }),
    ).toEqual({ supplier: 's1', billDate: '2026-09-01', dueDate: '', reference: 'INV-9', category: 'c1', branch: null, amount: 250, notes: '' });
  });

  it('shows the supplier fixed on a bill that has payments', async () => {
    configure(dialog({ value: 'b1' }));
    const fixture = TestBed.createComponent(SupplierBillFormModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController).expectOne((req) => req.url.endsWith('supplier-bills/b1')).flush(BILL);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-bill-supplier-locked]')?.textContent).toContain('Al Nour Supplies');
    expect(host.querySelector('[data-bill-supplier]')).toBeNull();
  });
});

/** An expense that pays a bill keeps the bill's supplier — shown, never offered. */
describe('an expense that pays a bill', () => {
  it('names the bill, and leaves the supplier out of the save', async () => {
    configure(dialog({ value: 'e1' }));
    const fixture = TestBed.createComponent(ExpenseFormModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('expenses/e1')).flush({
      _id: 'e1', code: 'EXP-00004', category: { _id: 'c1', name: 'Reagents', code: 'REAG' }, amount: 400, method: 'cash',
      expenseDate: '2026-09-05T00:00:00.000Z', supplier: NOUR, payee: 'Al Nour Supplies',
      bill: { _id: 'b1', code: 'BILL-00001', amount: 1000, paidAmount: 400, billStatus: 'partially_paid' },
    });
    await settle(fixture);

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-expense-bill]')?.textContent).toContain('lis.expenses.paysBill');
    expect(host.querySelector('[data-supplier-field]')).toBeNull();

    const modal = fixture.componentInstance as unknown as { form: { get(p: string): { setValue(v: unknown): void } | null }; store: { save(): void } };
    modal.form.get('notes')?.setValue('Second delivery');
    modal.store.save();
    const patch = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('expenses/e1'));
    expect(patch.request.body).not.toHaveProperty('supplier');
  });
});
