import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ApiService } from '../../../core/services/api.service';
import { ExpensesApi } from '../data-access/accounting.api';
import {
  DailyClosingSummary,
  ExpenseSummary,
  expenseDay,
  localDay,
  monthStart,
} from '../data-access/accounting.models';
import { DailyClosingPage } from '../daily-closing/daily-closing-page';
import { ExpenseCategoriesPage } from './expense-categories-page';
import { ExpenseCategoryFormModal } from './expense-category-form-modal';
import { PERM } from '../../../core/permissions/perm-keys';
import { ExpenseFormModal, ExpenseModalData, payeePreview } from './expense-form-modal';
import { ExpenseSummaryPage } from './expense-summary-page';
import { ExpensesDeletedPage } from './expenses-deleted-page';
import { ExpensesPage } from './expenses-page';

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

function dialog(
  value: string | ExpenseModalData,
  close: (result?: unknown) => void = () => undefined,
): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: typeof value === 'string' ? { value } : value },
    {
      provide: DialogRef,
      useValue: {
        disableClose: false,
        backdropClick: new Subject<MouseEvent>(),
        keydownEvents: new Subject<KeyboardEvent>(),
        close,
        closed: EMPTY,
      },
    },
  ];
}

type Modal = {
  form: { get(path: string): { setValue(value: unknown, options?: object): void; errors: Record<string, unknown> | null } | null };
  store: { save(): void };
};

/**
 * Every expense screen renders — the CLAUDE.md rule: a template mistake here
 * compiles and then leaves an empty page or dialog.
 */
describe('the expense screens render', () => {
  for (const [name, component] of [
    ['expenses list', ExpensesPage],
    ['deleted expenses', ExpensesDeletedPage],
    ['expenses summary', ExpenseSummaryPage],
    ['categories list', ExpenseCategoriesPage],
    ['daily closing', DailyClosingPage],
  ] as const) {
    it(`renders the ${name}`, () => {
      configure();
      const fixture = TestBed.createComponent(component as Type<unknown>);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  /**
   * The lab's exports are a workbook a worker builds — Excel, whatever is
   * picked. The toolbar offered CSV, Excel, PDF and Print, and all four
   * downloaded the same .xlsx; with the app's real client it is one button.
   */
  it('offers the export as ONE Excel button, with the app’s real API client', () => {
    configure([{ provide: EXPORT_API_CLIENT, useExisting: ApiService }]);
    expect(TestBed.inject(ApiService).exportFormats).toEqual(['xlsx']);
    const fixture = TestBed.createComponent(ExpensesPage);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('app-export-item [data-export-single]')).not.toBeNull();
    expect(host.querySelector('app-export-item sa-popup')).toBeNull();
  });

  for (const [name, component] of [
    ['expense form', ExpenseFormModal],
    ['category form', ExpenseCategoryFormModal],
  ] as const) {
    for (const value of ['new', '6a0000000000000000000001']) {
      it(`renders the ${name} for ${value === 'new' ? 'a new' : 'an existing'} record`, () => {
        configure(dialog(value));
        const fixture = TestBed.createComponent(component as Type<unknown>);
        fixture.detectChanges();
        expect(fixture.nativeElement).toBeTruthy();
      });
    }
  }
});

describe('recording an expense', () => {
  function render(create: (body: unknown) => Observable<unknown>) {
    configure([...dialog('new'), { provide: ExpensesApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(ExpenseFormModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as Modal;
    // Model only: writing the category picker's view would send it looking for a list.
    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.get('amount')?.setValue(850);
    return { fixture, modal };
  }

  it('sends the business day as the picker holds it, and blanks as "" — the value that clears', () => {
    const create = vi.fn(() => of({ _id: 'e1' }));
    const { modal } = render(create);
    modal.form.get('payee')?.setValue('  Al Nour Supplies ');
    modal.store.save();

    expect(create).toHaveBeenCalledWith({
      category: '6a0000000000000000000009',
      amount: 850,
      method: 'cash',
      expenseDate: localDay(),
      // The API validates a branch as an id: it has no empty value, and a null is ignored.
      branch: null,
      // No supplier: '' (a null would be dropped by the API as "not sent").
      supplier: '',
      payee: 'Al Nour Supplies',
      reference: '',
      notes: '',
    });
  });

  it('puts a closed day’s refusal on the date, where the form shows it', async () => {
    const { fixture, modal } = render(() =>
      throwError(
        () => new ApiValidationError('Day already closed', { expenseDate: ['The day is already closed'] }),
      ),
    );
    modal.store.save();
    await fixture.whenStable();

    expect(modal.form.get('expenseDate')?.errors).toBeTruthy();
  });

  it('reads the day an expense belongs to, and the month it falls in', () => {
    expect(expenseDay('2026-09-15T00:00:00.000Z')).toBe('2026-09-15');
    expect(expenseDay(null)).toBe(localDay());
    expect(monthStart('2026-09-15')).toBe('2026-09-01');
    expect(localDay(new Date(2026, 0, 5))).toBe('2026-01-05');
  });
});

/**
 * The supplier picker: the lookup offers active suppliers only, so the
 * expense's OWN supplier is an option of its own — an edit of an old expense
 * must still name who was paid, and send it back as it is.
 */
describe('the expense’s supplier', () => {
  const NOUR = { _id: '6a0000000000000000000011', name: 'Al Nour Supplies', code: 'SUP-00001', isActive: true, status: 'active' as const };
  const OLD = { _id: '6a0000000000000000000019', name: 'Old Co', code: 'SUP-00009', isActive: false, status: 'active' as const };
  const ROW = {
    _id: 'e1',
    code: 'EXP-00001',
    category: { _id: '6a0000000000000000000009', name: 'Reagents', code: 'REAG' },
    amount: 100,
    method: 'cash',
    expenseDate: '2026-09-15T00:00:00.000Z',
    supplier: OLD,
    payee: 'Old Co',
  };

  type SupplierModal = Modal & {
    payeeHint(): { key: string; name: string } | null;
    retiredPick(): string | null;
  };

  async function open(data: string | ExpenseModalData, api: object, extra: unknown[] = []) {
    configure([...dialog(data), { provide: ExpensesApi, useValue: api }, ...extra]);
    const fixture = TestBed.createComponent(ExpenseFormModal);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, modal: fixture.componentInstance as unknown as SupplierModal, host: fixture.nativeElement as HTMLElement };
  }

  it('starts a new expense from a supplier’s page linked to it, and says what the empty payee will read', async () => {
    const create = vi.fn(() => of({ _id: 'e2' }));
    const { modal, host } = await open({ value: 'new', supplier: NOUR }, { create, get: () => of(null) });

    expect(host.querySelector('[data-supplier-field]')?.textContent).toContain('Al Nour Supplies');
    // A hint only — the server fills the payee; the field is left as typed.
    expect(modal.payeeHint()).toEqual({ key: 'lis.expenses.payeeFromSupplier', name: 'Al Nour Supplies' });
    expect(host.querySelector('[data-payee-hint]')).toBeTruthy();

    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.get('amount')?.setValue(850);
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ supplier: NOUR._id, payee: '' }));
  });

  it('still names a retired supplier on an edit, and sends it back unchanged', async () => {
    const update = vi.fn(() => of({ _id: 'e1' }));
    const { modal, host } = await open('e1', { get: () => of(ROW), update });

    // The lookup would not offer it; the expense's own populated row does.
    expect(host.querySelector('[data-supplier-field]')?.textContent).toContain('Old Co');
    expect(modal.retiredPick()).toBe('inactive');
    expect(host.querySelector('[data-supplier-retired]')?.textContent).toContain(
      'lis.expenses.supplierNoLongerOffered.inactive',
    );
    // A typed payee stays as it is.
    expect(modal.payeeHint()).toBeNull();

    modal.store.save();
    expect(update).toHaveBeenCalledWith('e1', expect.objectContaining({ supplier: OLD._id, payee: 'Old Co' }));
  });

  it('unlinks with "" — a null would be dropped by the API and leave the link', async () => {
    const update = vi.fn(() => of({ _id: 'e1' }));
    const { modal } = await open('e1', { get: () => of(ROW), update });
    modal.form.get('supplier')?.setValue(null, { emitModelToViewChange: false });
    modal.store.save();
    expect(update).toHaveBeenCalledWith('e1', expect.objectContaining({ supplier: '', payee: 'Old Co' }));
  });

  it('leaves the link alone for someone who may not read the supplier directory', async () => {
    const update = vi.fn(() => of({ _id: 'e1' }));
    const noSuppliers = { has: (key: string) => key !== PERM.suppliersView, hasAny: () => true, hasAll: () => true };
    const { modal, host } = await open('e1', { get: () => of(ROW), update }, [
      { provide: PermissionsService, useValue: noSuppliers },
    ]);

    expect(host.querySelector('[data-supplier-field]')).toBeNull();
    expect(host.querySelector('[data-supplier-readonly]')?.textContent).toContain('Old Co');

    modal.store.save();
    const body = (update.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect('supplier' in body).toBe(false);
  });

  it('names the supplier on each row of the list, whatever has happened to it since', async () => {
    configure();
    const fixture = TestBed.createComponent(ExpensesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/expenses'))
      .flush({
        data: [
          { ...ROW, _id: 'e1', supplier: NOUR },
          { ...ROW, _id: 'e2', supplier: { ...OLD, isActive: true, status: 'deleted' } },
          { ...ROW, _id: 'e3', supplier: null, payee: 'The landlord' },
        ],
        pagination: { total: 3, page: 1, limit: 20, pages: 1 },
      });
    await fixture.whenStable();
    fixture.detectChanges();

    const cells = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-row-supplier]')].map(
      (cell) => cell.textContent?.trim() ?? '',
    );
    expect(cells).toHaveLength(3);
    expect(cells[0]).toBe('Al Nour Supplies');
    // Deleted since: still named, and marked.
    expect(cells[1]).toContain('Old Co');
    expect(cells[1]).toContain('lis.suppliers.state.deleted');
    expect(cells[2]).toBe('—');
  });

  it('previews the payee by the server’s own rule', () => {
    // An empty payee takes the supplier's name.
    expect(payeePreview('', null, 'Al Nour Supplies')).toBe('Al Nour Supplies');
    // Still the previous supplier's name — spaced and cased differently — so it follows.
    expect(payeePreview('  old   CO ', 'Old Co', 'Al Nour Supplies')).toBe('Al Nour Supplies');
    // Typed by somebody: kept.
    expect(payeePreview('Mr. Hassan', 'Old Co', 'Al Nour Supplies')).toBeNull();
    // The supplier did not change: nothing to follow.
    expect(payeePreview('Old Co', 'Old Co', 'Old Co')).toBeNull();
    // Unlinked: the payee is left alone.
    expect(payeePreview('', 'Old Co', null)).toBeNull();
  });
});

/** The period report: the server's total, each row's share of it as its bar. */
describe('the expenses summary', () => {
  async function render(summary: ExpenseSummary) {
    configure();
    const fixture = TestBed.createComponent(ExpenseSummaryPage);
    fixture.detectChanges();
    const request = TestBed.inject(HttpTestingController).expectOne((req) =>
      req.url.includes('expenses/summary'),
    );
    request.flush(summary);
    await fixture.whenStable();
    fixture.detectChanges();
    return { host: fixture.nativeElement as HTMLElement, url: request.request.urlWithParams };
  }

  it('asks for this month by category, and draws each row as its share of the server’s total', async () => {
    const today = localDay();
    const { host, url } = await render({
      from: monthStart(today),
      to: today,
      groupBy: 'category',
      total: 2000,
      count: 5,
      groups: [
        { key: 'c1', name: 'Reagents', code: 'REAG', total: 1500, count: 3 },
        { key: 'c2', name: null, code: null, total: 500, count: 2 },
      ],
    });

    expect(url).toContain(`from=${monthStart(today)}`);
    expect(url).toContain(`to=${today}`);
    expect(url).toContain('groupBy=category');

    const lines = [...host.querySelectorAll('[data-summary-line]')];
    expect(lines).toHaveLength(2);
    expect(lines[0].textContent).toContain('Reagents');
    expect(lines[0].textContent).toContain('75%');
    expect(lines[1].textContent).toContain('lis.expenseSummary.uncategorised');
    expect(lines[1].textContent).toContain('25%');

    const bars = [...host.querySelectorAll<HTMLElement>('[data-summary-bar]')].map((bar) => bar.style.width);
    expect(bars).toEqual(['75%', '25%']);
  });

  it('names a method group by the method, and says when nothing was spent', async () => {
    const { host } = await render({ from: '2026-09-01', to: '2026-09-15', groupBy: 'method', total: 0, count: 0, groups: [] });
    expect(host.querySelector('[data-summary-table]')?.textContent).toContain('lis.expenseSummary.nothingSpent');
  });
});

/** The closing sets what was paid out against what was taken. */
describe('the daily closing', () => {
  const day = (overrides: Partial<DailyClosingSummary>): DailyClosingSummary => ({
    date: localDay(),
    status: 'open',
    totalVisits: 4,
    totalTests: 9,
    totalRevenue: 1300,
    totalCash: 100,
    totalCard: 1200,
    totalBankTransfer: 0,
    totalDiscount: 0,
    totalInsurance: 0,
    totalPending: 50,
    totalExpenses: 180,
    totalCashExpenses: 180,
    netCash: -80,
    ...overrides,
  });

  async function render(summary: DailyClosingSummary) {
    configure();
    const fixture = TestBed.createComponent(DailyClosingPage);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.includes('daily-closing/summary'))
      .flush(summary);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('offers to close an open today, and warns when more cash went out than came in', async () => {
    const host = await render(day({}));
    expect(host.querySelector('[data-closing-status]')?.textContent).toContain('lis.dailyClosing.status.open');
    expect(host.textContent).toContain('lis.dailyClosing.close');
    expect(host.textContent).toContain('lis.dailyClosing.netCashNegative');
    expect(host.textContent).toContain('lis.dailyClosing.drawer');
  });

  it('offers nothing to close once the day is closed, and says who closed it', async () => {
    const host = await render(
      day({
        status: 'closed',
        netCash: 20,
        totalCash: 200,
        // The shape the live API returns for a closed day: `closedBy` populated.
        closedBy: { _id: '6a3a23fb5248934a9c821efa', username: 'admin', name: { ar: 'مدير النظام', en: 'Super Admin' } },
        createdAt: '2026-09-15T14:50:09.052Z',
      }),
    );
    expect(host.querySelector('[data-closing-status]')?.textContent).toContain('lis.dailyClosing.status.closed');
    expect(host.querySelector('[data-closed-by]')?.textContent).toMatch(/مدير النظام|Super Admin/);
    expect(host.textContent).not.toContain('lis.dailyClosing.close ');
    expect(host.textContent).not.toContain('lis.dailyClosing.netCashNegative');
  });
});
