import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, Observable, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TestCategoriesApi } from '../../test-catalog/data-access/test-catalog.api';
import { CategoryFormModal } from '../../test-catalog/categories/category-form-modal';
import { TaxCodesApi } from '../data-access/accounting.api';
import { DailyClosingSummary, InvoiceSummary, localDay } from '../data-access/accounting.models';
import { DailyClosingPage } from '../daily-closing/daily-closing-page';
import { InvoiceDetailModal } from '../invoices/invoice-detail-modal';
import { TaxCodeFormModal } from './tax-code-form-modal';
import { TaxCodesDeletedPage } from './tax-codes-deleted-page';
import { TaxSettingsCard } from './tax-settings-card';
import { TaxesPage } from './taxes-page';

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

function dialog(data: unknown, close: (result?: unknown) => void = () => undefined): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: data },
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
  form: {
    get(path: string): { setValue(value: unknown, options?: object): void; value: unknown } | null;
  };
  store: { save(): void };
};

/**
 * Every tax screen renders — the CLAUDE.md rule: a template mistake compiles and
 * then leaves an empty page or dialog, and nothing but rendering sees it.
 */
describe('the tax screens render', () => {
  for (const [name, component] of [
    ['taxes page', TaxesPage],
    ['deleted codes', TaxCodesDeletedPage],
    ['settings card', TaxSettingsCard],
  ] as const) {
    it(`renders the ${name}`, () => {
      configure();
      const fixture = TestBed.createComponent(component as Type<unknown>);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('renders the code form for a new code', () => {
    configure(dialog({ value: 'new' }));
    const fixture = TestBed.createComponent(TaxCodeFormModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-tax-code-rate]')).not.toBeNull();
  });

  it('renders the code form for an existing code, an exempt one read-only at 0%', async () => {
    configure(dialog({ value: 'tc1' }));
    const fixture = TestBed.createComponent(TaxCodeFormModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.method === 'GET' && req.url.endsWith('tax-codes/tc1'))
      .flush({ _id: 'tc1', code: 'EXEMPT', name: { ar: 'معفى', en: 'Exempt' }, rate: 0, kind: 'exempt', status: 'active' });
    await fixture.whenStable();
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('[data-tax-code-rate]')).not.toBeNull();
    const modal = fixture.componentInstance as unknown as Modal;
    expect(modal.form.get('code')?.value).toBe('EXEMPT');
    expect(modal.form.get('kind')?.value).toBe('exempt');
  });
});

describe('a tax code', () => {
  function render(create: (body: unknown) => Observable<unknown>) {
    configure([...dialog({ value: 'new' }), { provide: TaxCodesApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(TaxCodeFormModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name.ar')?.setValue('معفى');
    modal.form.get('name.en')?.setValue('Exempt');
    return { fixture, modal };
  }

  it('sends a standard code upper-cased, at its rate', () => {
    const create = vi.fn(() => of({ _id: 't1' }));
    const { modal } = render(create);
    modal.form.get('code')?.setValue(' vat14 ');
    modal.form.get('rate')?.setValue(14);
    modal.store.save();

    expect(create).toHaveBeenCalledWith({
      code: 'VAT14',
      name: { ar: 'معفى', en: 'Exempt' },
      rate: 14,
      kind: 'standard',
      isActive: true,
      notes: '',
    });
  });

  it('pins an exempt code to 0% — the server refuses any other rate on one', async () => {
    const create = vi.fn(() => of({ _id: 't1' }));
    const { fixture, modal } = render(create);
    modal.form.get('code')?.setValue('EXEMPT');
    modal.form.get('kind')?.setValue('exempt');
    await fixture.whenStable();
    fixture.detectChanges();

    expect(modal.form.get('rate')?.value).toBe(0);
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ kind: 'exempt', rate: 0 }));
  });
});

describe('the tax settings', () => {
  async function render(settings: object) {
    configure();
    const fixture = TestBed.createComponent(TaxSettingsCard);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('tax-codes/settings')).flush(settings);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement };
  }

  it('shows the price and default options only once tax is on', async () => {
    const off = await render({ enabled: false, pricesIncludeTax: false, defaultTaxCode: null });
    expect(off.host.querySelector('[data-tax-options]')).toBeNull();

    const on = await render({ enabled: true, pricesIncludeTax: true, defaultTaxCode: null });
    expect(on.host.querySelector('[data-tax-options]')).not.toBeNull();
  });

  it("saves every setting, with '' as the way to clear the default — the API drops a null", async () => {
    const { fixture, http } = await render({ enabled: false, pricesIncludeTax: false, defaultTaxCode: null });
    const card = fixture.componentInstance as unknown as Modal;
    card.form.get('enabled')?.setValue(true);
    card.store.save();

    const patch = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('tax-codes/settings'));
    expect(patch.request.body).toEqual({ enabled: true, pricesIncludeTax: false, defaultTaxCode: '' });
  });
});

/** An invoice shows the tax it was ISSUED with, one row per code, as a return reads it. */
describe('the invoice detail', () => {
  const summary = (overrides: Partial<InvoiceSummary>): InvoiceSummary => ({
    subtotal: 330,
    discountAmount: 0,
    insuranceCoverage: 0,
    patientShare: 365,
    total: 365,
    paidAmount: 0,
    remainingAmount: 365,
    status: 'issued',
    ...overrides,
  });

  async function render(value: InvoiceSummary) {
    configure(dialog({ invoiceId: 'inv1' }));
    const fixture = TestBed.createComponent(InvoiceDetailModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/invoices/inv1'))) request.flush({ _id: 'inv1' });
    http.expectOne((req) => req.url.endsWith('/invoices/inv1/summary')).flush(value);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('lists each code with what it covered and what it added', async () => {
    const host = await render(
      summary({
        taxMode: 'exclusive',
        netAmount: 330,
        taxAmount: 35,
        taxBreakdown: [
          { code: 'VAT14', kind: 'standard', rate: 14, base: 250, tax: 35 },
          { code: 'EXEMPT', kind: 'exempt', rate: 0, base: 80, tax: 0 },
        ],
      }),
    );
    const rows = host.querySelectorAll('[data-invoice-tax-row]');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('VAT14');
    expect(rows[0].textContent).toContain('14%');
    expect(rows[0].textContent).toContain('35');
    expect(rows[1].textContent).toContain('lis.taxes.kind.exempt');
    expect(host.querySelector('[data-invoice-net]')?.textContent).toContain('330');
  });

  it('shows no tax on an invoice issued before tax, or with it off', async () => {
    const host = await render(summary({ total: 330, patientShare: 330, remainingAmount: 330 }));
    expect(host.querySelector('[data-invoice-net]')).toBeNull();
    expect(host.querySelectorAll('[data-invoice-tax-row]')).toHaveLength(0);
  });
});

describe('the daily closing', () => {
  it('reports the tax billed on the day, and nothing on a day before tax', async () => {
    const day = (totalTax?: number): DailyClosingSummary => ({
      date: localDay(),
      status: 'open',
      totalVisits: 1,
      totalTests: 2,
      totalRevenue: 365,
      totalCash: 365,
      totalCard: 0,
      totalBankTransfer: 0,
      totalDiscount: 0,
      totalInsurance: 0,
      totalPending: 0,
      totalExpenses: 0,
      totalCashExpenses: 0,
      netCash: 365,
      ...(totalTax === undefined ? {} : { totalTax }),
    });

    for (const [value, shown] of [[35, true], [undefined, false]] as const) {
      configure();
      const fixture = TestBed.createComponent(DailyClosingPage);
      fixture.detectChanges();
      TestBed.inject(HttpTestingController)
        .expectOne((req) => req.url.includes('daily-closing/summary'))
        .flush(day(value));
      await fixture.whenStable();
      fixture.detectChanges();
      const row = (fixture.nativeElement as HTMLElement).querySelector('[data-closing-tax]');
      expect(!!row).toBe(shown);
      if (shown) expect(row?.textContent).toContain('35');
    }
  });
});

/** A category names the tax its tests inherit; empty inherits in turn. */
describe('the category form', () => {
  it("offers a tax code, and sends '' to inherit — the API drops a null as \"not sent\"", () => {
    const create = vi.fn(() => of({ _id: 'c1' }));
    configure([
      ...dialog({ value: 'new' }),
      { provide: TestCategoriesApi, useValue: { create, get: () => of(null) } },
    ]);
    const fixture = TestBed.createComponent(CategoryFormModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-category-tax-code]')).not.toBeNull();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('Chemistry');
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ name: 'Chemistry', taxCode: '' }));
  });
});
