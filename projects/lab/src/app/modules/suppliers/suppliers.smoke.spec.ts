import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { provideModal } from '@space/ui-modal';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { providePageHead } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../app.routes';
import { PERM } from '../../core/permissions/perm-keys';
import { localDay } from '../accounting/data-access/accounting.models';
import { SuppliersApi } from './data-access/suppliers.api';
import { SupplierRow, SupplierSummary, supplierNameKey, supplierState } from './data-access/suppliers.models';
import { periodOfRange, SupplierDetailPage } from './supplier-detail-page';
import { SupplierFormModal } from './supplier-form-modal';
import { SuppliersDeletedPage } from './suppliers-deleted-page';
import { SuppliersPage } from './suppliers-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALL = { has: () => true, hasAny: () => true, hasAll: () => true };

function configure(extra: unknown[] = [], permissions: unknown = ALL, routeTable: unknown[] = []): void {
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
      provideRouter(routeTable as never[]),
      { provide: PermissionsService, useValue: permissions },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...extra,
    ] as never[],
  });
}

function dialog(value: string): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: { value } },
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
  ];
}

type Modal = {
  form: { get(path: string): { setValue(value: unknown): void; errors: Record<string, unknown> | null } | null };
  store: { save(): void };
};

const SUPPLIER: SupplierRow = {
  _id: '6a0000000000000000000011',
  code: 'SUP-00001',
  name: 'Al Nour Supplies',
  contactPerson: 'Mr. Hassan',
  phone: '01001234567',
  email: 'sales@alnour.example',
  taxNumber: '300123456700003',
  commercialRegister: 'CR-55123',
  address: '12 Tahrir St.',
  notes: null,
  isActive: true,
  status: 'active',
};

const page = (items: unknown[]) => ({
  data: items,
  pagination: { total: items.length, page: 1, limit: 20, pages: 1 },
});

/** The CLAUDE.md rule: every screen and modal renders, or a template slip ships an empty page. */
describe('the supplier screens render', () => {
  it('has its three routes, the literal one before the id', () => {
    const shell = (routes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    const paths = shell.map((route) => route.path);
    expect(paths).toContain('suppliers');
    expect(paths.indexOf('suppliers/deleted')).toBeGreaterThan(-1);
    expect(paths.indexOf('suppliers/deleted')).toBeLessThan(paths.indexOf('suppliers/:id'));
  });

  for (const [name, component] of [
    ['suppliers list', SuppliersPage],
    ['deleted suppliers', SuppliersDeletedPage],
  ] as const) {
    it(`renders the ${name}`, () => {
      configure([...provideModal()]);
      const fixture = TestBed.createComponent(component as Type<unknown>);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  for (const value of ['new', SUPPLIER._id]) {
    it(`renders the form for ${value === 'new' ? 'a new' : 'an existing'} supplier`, () => {
      configure(dialog(value));
      const fixture = TestBed.createComponent(SupplierFormModal);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('draws a listed supplier with its contact, VAT number and state', async () => {
    configure([...provideModal()]);
    const fixture = TestBed.createComponent(SuppliersPage);
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/suppliers'))
      .flush(page([SUPPLIER, { ...SUPPLIER, _id: 's2', code: 'SUP-00002', name: 'Old Co', isActive: false }]));
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const names = [...host.querySelectorAll('[data-row-name]')].map((cell) => cell.textContent?.trim());
    expect(names).toEqual(['Al Nour Supplies', 'Old Co']);
    expect(host.textContent).toContain('Mr. Hassan');
    expect(host.textContent).toContain('300123456700003');
    const states = [...host.querySelectorAll('[data-row-active]')].map((cell) => cell.textContent?.trim());
    expect(states).toEqual(['common.active', 'common.inactive']);
  });

  it('offers a deleted supplier back', async () => {
    configure([...provideModal()]);
    const fixture = TestBed.createComponent(SuppliersDeletedPage);
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/suppliers/deleted'))
      .flush(page([{ ...SUPPLIER, status: 'deleted', deletedAt: '2026-09-20T10:00:00.000Z' }]));
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-row-name]')?.textContent).toContain('Al Nour Supplies');
    expect(host.querySelector('[data-restore]')).toBeTruthy();
  });
});

describe('saving a supplier', () => {
  it('sends a new supplier trimmed, its blanks as "" and no code when none was typed', () => {
    const create = vi.fn(() => of({ ...SUPPLIER }));
    configure([...dialog('new'), { provide: SuppliersApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(SupplierFormModal);
    fixture.detectChanges();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('  Al Nour Supplies ');
    modal.form.get('phone')?.setValue(' 0100 ');
    modal.store.save();

    expect(create).toHaveBeenCalledWith({
      name: 'Al Nour Supplies',
      contactPerson: '',
      phone: '0100',
      email: '',
      taxNumber: '',
      commercialRegister: '',
      address: '',
      notes: '',
      isActive: true,
    });
  });

  it('clears an emptied field with "" on an edit, and shows a taken name under the name', async () => {
    const update = vi.fn(() =>
      throwError(() => new ApiValidationError('Validation failed', { name: ['exceptions.alreadyExists'] })),
    );
    configure([
      ...dialog(SUPPLIER._id),
      { provide: SuppliersApi, useValue: { get: () => of({ ...SUPPLIER }), update } },
    ]);
    const fixture = TestBed.createComponent(SupplierFormModal);
    fixture.detectChanges();
    await fixture.whenStable();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('phone')?.setValue('');
    modal.form.get('isActive')?.setValue(false);
    modal.store.save();
    await fixture.whenStable();

    expect(update).toHaveBeenCalledWith(SUPPLIER._id, {
      name: 'Al Nour Supplies',
      code: 'SUP-00001',
      contactPerson: 'Mr. Hassan',
      // NOT null: the API drops a null as "not sent", and the old number would stay.
      phone: '',
      email: 'sales@alnour.example',
      taxNumber: '300123456700003',
      commercialRegister: 'CR-55123',
      address: '12 Tahrir St.',
      notes: '',
      isActive: false,
    });
    expect(modal.form.get('name')?.errors).toBeTruthy();
  });

  it('folds names and reads a supplier’s standing the way the server does', () => {
    expect(supplierNameKey('  Al   Nour  Supplies ')).toBe(supplierNameKey('al nour supplies'));
    expect(supplierState({ isActive: true, status: 'active' })).toBe('active');
    expect(supplierState({ isActive: false, status: 'active' })).toBe('inactive');
    expect(supplierState({ isActive: true, status: 'deleted' })).toBe('deleted');
  });
});

/** One supplier's page: its card, what was spent with it by category, and its expenses. */
describe('the supplier page', () => {
  const SUMMARY: SupplierSummary = {
    supplier: { _id: SUPPLIER._id, code: SUPPLIER.code, name: SUPPLIER.name, isActive: true },
    from: null,
    to: null,
    count: 7,
    total: 12450.5,
    lastExpenseDate: '2026-09-27T00:00:00.000Z',
    categories: [
      { category: 'c1', name: 'Reagents', code: 'REAG', count: 5, total: 11200 },
      { category: 'c2', name: 'Maintenance', code: 'EXC-00002', count: 2, total: 1250.5 },
    ],
  };

  async function open(url: string, permissions: unknown = ALL) {
    configure([...provideModal(), ...providePageHead()], permissions, [{ path: 'suppliers/:id', component: SupplierDetailPage }]);
    const harness = await RouterTestingHarness.create(url);
    await harness.fixture.whenStable();
    const http = TestBed.inject(HttpTestingController);
    return { harness, http, host: () => harness.routeNativeElement as HTMLElement };
  }

  async function settle(harness: RouterTestingHarness): Promise<void> {
    await harness.fixture.whenStable();
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
  }

  it('opens on the whole history: the card, the server’s total, each category’s share, its expenses', async () => {
    const { harness, http, host } = await open(`/suppliers/${SUPPLIER._id}`);

    http.expectOne((req) => req.url.endsWith(`/suppliers/${SUPPLIER._id}`)).flush(SUPPLIER);
    const summary = http.expectOne((req) => req.url.includes(`/suppliers/${SUPPLIER._id}/summary`));
    // No window at all — not "this month", not "this year".
    expect(summary.request.urlWithParams).not.toContain('from=');
    expect(summary.request.urlWithParams).not.toContain('to=');
    summary.flush(SUMMARY);

    const list = http.expectOne((req) => req.url.endsWith('/expenses'));
    // Scoped to this supplier, and to no period.
    expect(list.request.params.get('supplier')).toBe(SUPPLIER._id);
    expect(list.request.params.get('expenseDate[gte]')).toBeNull();
    list.flush(
      page([
        {
          _id: 'e1',
          code: 'EXP-00001',
          category: { _id: 'c1', name: 'Reagents', code: 'REAG' },
          amount: 850,
          method: 'cash',
          expenseDate: '2026-09-15T00:00:00.000Z',
          supplier: { _id: SUPPLIER._id, name: SUPPLIER.name, code: SUPPLIER.code, isActive: true, status: 'active' },
          payee: 'Al Nour Supplies',
        },
      ]),
    );
    await settle(harness);

    const el = host();
    expect(el.querySelector('[data-supplier-name]')?.textContent).toContain('Al Nour Supplies');
    expect(el.querySelector('[data-supplier-card]')?.textContent).toContain('300123456700003');
    expect(el.querySelector('[data-summary-period]')?.textContent).toContain('lis.suppliers.detail.allHistory');

    const lines = [...el.querySelectorAll('[data-summary-category]')];
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toContain('Reagents');
    // 11200 of 12450.5 — multiplied before dividing.
    expect(lines[0].textContent).toContain('90%');
    expect(lines[1].textContent).toContain('10%');
    const bars = [...el.querySelectorAll<HTMLElement>('[data-summary-bar]')].map((bar) => bar.style.width);
    expect(bars).toEqual(['90%', '10%']);

    expect(el.querySelector('[data-supplier-expenses]')?.textContent).toContain('EXP-00001');
    expect(el.querySelector('[data-record-expense]')).toBeTruthy();
  });

  it('asks for the period the expenses are filtered on, as whole days', async () => {
    const from = new Date(2026, 8, 1, 0, 0, 0, 0).toISOString();
    const to = new Date(2026, 8, 30, 23, 59, 59, 999).toISOString();
    const { http } = await open(`/suppliers/${SUPPLIER._id}?frd.expenseDate=${from}~${to}`);

    http.expectOne((req) => req.url.endsWith(`/suppliers/${SUPPLIER._id}`)).flush(SUPPLIER);
    const summary = http.expectOne((req) => req.url.includes(`/suppliers/${SUPPLIER._id}/summary`));
    expect(summary.request.urlWithParams).toContain('from=2026-09-01');
    expect(summary.request.urlWithParams).toContain('to=2026-09-30');

    const list = http.expectOne((req) => req.url.endsWith('/expenses'));
    expect(list.request.params.get('supplier')).toBe(SUPPLIER._id);
    expect(list.request.params.get('expenseDate[gte]')).toBe(from);
  });

  it('says when nothing was spent, and offers no new expense for a retired supplier', async () => {
    const { harness, http, host } = await open(`/suppliers/${SUPPLIER._id}`);
    http.expectOne((req) => req.url.endsWith(`/suppliers/${SUPPLIER._id}`)).flush({ ...SUPPLIER, isActive: false });
    http
      .expectOne((req) => req.url.includes('/summary'))
      .flush({ ...SUMMARY, count: 0, total: 0, lastExpenseDate: null, categories: [] });
    http.expectOne((req) => req.url.endsWith('/expenses')).flush(page([]));
    await settle(harness);

    const el = host();
    expect(el.querySelector('[data-summary-nothing]')).toBeTruthy();
    expect(el.querySelector('[data-supplier-standing]')?.textContent).toContain('lis.suppliers.detail.standing.inactive');
    expect(el.querySelector('[data-record-expense]')?.classList.contains('hidden')).toBe(true);
  });

  it('shows the card alone to someone who may not see expenses — and asks for no figures', async () => {
    const noExpenses = { has: (key: string) => key !== PERM.expensesView, hasAny: () => true, hasAll: () => true };
    const { harness, http, host } = await open(`/suppliers/${SUPPLIER._id}`, noExpenses);
    http.expectOne((req) => req.url.endsWith(`/suppliers/${SUPPLIER._id}`)).flush(SUPPLIER);
    await settle(harness);

    http.expectNone((req) => req.url.includes('/summary'));
    http.expectNone((req) => req.url.endsWith('/expenses'));
    const el = host();
    expect(el.querySelector('[data-supplier-card]')).toBeTruthy();
    expect(el.querySelector('[data-spending-hidden]')).toBeTruthy();
    expect(el.querySelector('[data-supplier-summary]')).toBeNull();
  });

  it('says how much is still owed to the supplier, from its bills, and lists them', async () => {
    const { harness, http, host } = await open(`/suppliers/${SUPPLIER._id}`);
    http.expectOne((req) => req.url.endsWith(`/suppliers/${SUPPLIER._id}`)).flush(SUPPLIER);

    const owed = http.expectOne((req) => req.url.includes('/supplier-bills/outstanding'));
    expect(owed.request.urlWithParams).toContain(`supplier=${SUPPLIER._id}`);
    owed.flush({
      suppliers: [{ supplier: { _id: SUPPLIER._id, name: SUPPLIER.name }, count: 2, billed: 1600, paid: 400, remaining: 1200, open: 2, overdue: 600, nextDue: '2026-10-05T00:00:00.000Z' }],
      totals: { suppliers: 1, billed: 1600, paid: 400, remaining: 1200, overdue: 600, open: 2 },
    });
    const bills = http.expectOne((req) => req.url.endsWith('/supplier-bills'));
    expect(bills.request.params.get('supplier')).toBe(SUPPLIER._id);
    bills.flush(
      page([
        {
          _id: 'b1', code: 'BILL-00001', supplier: SUPPLIER._id, billDate: '2026-09-01T00:00:00.000Z',
          category: 'c1', amount: 1000, paidAmount: 400, billStatus: 'partially_paid', status: 'active',
        },
      ]),
    );
    for (const request of http.match((req) => req.url.includes('/summary') || req.url.endsWith('/expenses'))) {
      request.flush(request.request.url.includes('/summary') ? SUMMARY : page([]));
    }
    await settle(harness);

    const el = host();
    expect(el.querySelector('[data-owed-remaining]')?.textContent).toContain('1,200');
    const rows = el.querySelectorAll('[data-supplier-bill]');
    expect(rows).toHaveLength(1);
    // What is left on the bill: 1000 − 400.
    expect(rows[0].textContent).toContain('600');
    expect(el.querySelector('[data-supplier-new-bill]')).toBeTruthy();
  });

  it('reads an applied range back as the days it covers', () => {
    const from = new Date(2026, 8, 1, 0, 0, 0, 0).toISOString();
    const to = new Date(2026, 8, 30, 23, 59, 59, 999).toISOString();
    expect(periodOfRange({ from, to })).toEqual({ from: '2026-09-01', to: '2026-09-30' });
    expect(periodOfRange(undefined)).toEqual({ from: null, to: null });
    expect(periodOfRange({ from: new Date().toISOString() }).from).toBe(localDay());
  });
});
