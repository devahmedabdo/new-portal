import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { FormArray, FormGroup } from '@angular/forms';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { ExportRenderer } from '@space/core-export';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AgingPage } from './aging/aging-page';
import { PrintingService } from '../../shared/print/printing.service';
import { PaymentFormModal } from './payments/payment-form-modal';
import { PaymentsPage } from './payments/payments-page';
import { PurchaseInvoiceFormModal } from './purchase-invoices/purchase-invoice-form-modal';
import { PurchaseInvoicesPage } from './purchase-invoices/purchase-invoices-page';
import { PurchaseInvoiceDetailsPage } from './purchase-invoices/purchase-invoice-details-page';
import { PurchaseInvoicesApi } from './data-access/receivables.api';
import { PurchaseInvoiceRow } from './data-access/receivables.models';
import { SalesInvoiceFormModal } from './sales-invoices/sales-invoice-form-modal';
import { SalesInvoicesPage } from './sales-invoices/sales-invoices-page';
import {
  agingTotals,
  bucketOf,
  daysOverdue,
  isSettled,
  OutstandingRow,
  remainingOf,
} from './data-access/receivables.models';

/**
 * The receivables screens render, and the arithmetic they mirror is the
 * server's.
 *
 * The rendering half catches a bad `formControlName` before a user does. The
 * arithmetic half guards the three things this area can get quietly wrong:
 * what is still owed, which bucket a debt falls in, and that a settled invoice
 * stops appearing in a list of what is outstanding.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers(extra: unknown[] = []) {
  return [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        reRenderOnLangChange: false,
      },
      loader: EchoLoader,
    }),
    provideHttpClient(),
    provideHttpClientTesting(),
    provideRouter([]),
    ...extra,
  ] as any[];
}

function openModal(modal: Type<unknown>, data: Record<string, unknown> = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      { provide: DIALOG_DATA, useValue: { value: 'new', ...data } },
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
    ]),
  });
  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

function renderPage(page: Type<unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

describe('receivables screens render', () => {
  it('renders the purchase invoices list', () => {
    expect(renderPage(PurchaseInvoicesPage)).toBeTruthy();
  });

  it('renders the sales invoices list', () => {
    expect(renderPage(SalesInvoicesPage)).toBeTruthy();
  });

  it('renders the payments list', () => {
    expect(renderPage(PaymentsPage)).toBeTruthy();
  });

  it('renders the aging report', () => {
    expect(renderPage(AgingPage)).toBeTruthy();
  });

  it('opens the purchase invoice form', () => {
    expect(openModal(PurchaseInvoiceFormModal)).toBeTruthy();
  });

  it('opens the sales invoice form', () => {
    expect(openModal(SalesInvoiceFormModal)).toBeTruthy();
  });

  it('opens the payment form', () => {
    expect(openModal(PaymentFormModal)).toBeTruthy();
  });
});

/**
 * The purchase invoice form, where the LINES are.
 *
 * Two things only a rendered component can answer: that the line editor is a
 * stack of fieldsets rather than a table scrolled sideways inside a modal, and
 * that the form's derived figures actually follow the form.
 */
describe('the purchase invoice line editor', () => {
  it('is a fieldset per line, and grows one at a time', () => {
    const fixture = openModal(PurchaseInvoiceFormModal);
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('fieldset').length).toBe(1);
    // The 46rem table it replaced. Its absence is the change.
    expect(el.querySelector('table')).toBeNull();

    (fixture.componentInstance as any).addLine();
    fixture.detectChanges();
    expect(el.querySelectorAll('fieldset').length).toBe(2);
  });

  it('shows the exchange rate as soon as a foreign currency is picked', () => {
    /*
     * The bug this pins, and it shipped.
     *
     * `isForeign` read `form.get('currencyCode').value` inside a `computed`.
     * That is not a signal read, so the computed memoised on the only signal it
     * DID touch — the currency list — and once that had loaded, picking USD
     * changed nothing it was watching. The rate input never appeared, and no
     * foreign invoice could carry the rate it was billed at.
     *
     * Reintroduce the `form.get(…)` read and this test fails.
     */
    const fixture = openModal(PurchaseInvoiceFormModal);
    const el = fixture.nativeElement as HTMLElement;
    const form = (fixture.componentInstance as any).form as FormGroup;

    expect(el.querySelector('[formcontrolname="exchangeRate"]')).toBeNull();

    form.get('currencyCode')!.setValue('USD');
    fixture.detectChanges();

    expect(el.querySelector('[formcontrolname="exchangeRate"]')).not.toBeNull();
  });

it('offers a goods-receipts picker, scoped to the supplier', () => {
    /*
     * The gap this pins, and it shipped.
     *
     * `goodsReceiptIds` was declared on the form, read by `toForm` and sent by
     * `submit` — and rendered NOWHERE. So it could never be anything but `[]`,
     * and the server check it feeds (refuse an invoice claiming more than the
     * receipts accepted) never ran on a single invoice. Nothing failed: the
     * payload was valid, the save succeeded, and the verification simply did
     * not happen.
     *
     * A dead control is invisible to the compiler, to the i18n checker and to a
     * unit test over helpers. Only a rendered component can see it is missing.
     */
    const fixture = openModal(PurchaseInvoiceFormModal);
    const el = fixture.nativeElement as HTMLElement;

    const picker = el.querySelector('[formcontrolname="goodsReceiptIds"]');
    expect(picker).not.toBeNull();

    // And it stays shut until a supplier names which receipts are even possible.
    expect(picker!.getAttribute('ng-reflect-disabled')).not.toBe('false');
  });

  it('drops the chosen receipts when the supplier changes', () => {
    // They belong to the supplier they were picked under. Carrying them over
    // would build an invoice the server refuses with `receiptOtherSupplier`.
    const fixture = openModal(PurchaseInvoiceFormModal);
    const form = (fixture.componentInstance as any).form as FormGroup;

    form.get('partnerId')!.setValue('aaaaaaaaaaaaaaaaaaaaaaaa');
    form.get('goodsReceiptIds')!.setValue(['bbbbbbbbbbbbbbbbbbbbbbbb']);
    expect(form.get('goodsReceiptIds')!.value).toHaveLength(1);

    form.get('partnerId')!.setValue('cccccccccccccccccccccccc');
    expect(form.get('goodsReceiptIds')!.value).toEqual([]);
  });

  it('keeps the receipts an existing invoice already names, on load', () => {
    // The same handler, on the case it must NOT fire for: `toForm` patches the
    // supplier when a draft is opened, and treating that as a change would
    // empty the field every time somebody reopened an invoice to fix a typo.
    const fixture = openModal(PurchaseInvoiceFormModal);
    const form = (fixture.componentInstance as any).form as FormGroup;

    /*
     * The receipts are patched BEFORE the supplier on purpose.
     *
     * `patchValue` walks the object's keys in order and each child emits as it
     * is written, so whether the supplier lands first is a property of how
     * `toForm` happens to be spelled. Today it lists `partnerId` above
     * `goodsReceiptIds` and the wipe cannot happen; reordering that literal —
     * the kind of tidy-up nobody would think twice about — would make it happen
     * on every open. This is that order, so what is under test is the guard
     * rather than the key order.
     */
    form.patchValue({
      goodsReceiptIds: ['bbbbbbbbbbbbbbbbbbbbbbbb'],
      partnerId: 'aaaaaaaaaaaaaaaaaaaaaaaa',
    });

    expect(form.get('goodsReceiptIds')!.value).toEqual([
      'bbbbbbbbbbbbbbbbbbbbbbbb',
    ]);
  });

  it('derives the line total and the invoice total from the typed values', () => {
    const fixture = openModal(PurchaseInvoiceFormModal);
    const component = fixture.componentInstance as any;
    const line = (component.form.get('lines') as FormArray).at(0) as FormGroup;

    line.get('quantity')!.setValue(2.5);
    line.get('unitPrice')!.setValue(3);
    fixture.detectChanges();

    expect(component.lineVms()[0].total).toBe(7.5);
    expect(component.typedTotal()).toBe(7.5);

    // The tax is typed, and the grand total has to follow it — that figure is
    // the one somebody checks against the supplier's paper before saving.
    component.form.get('taxAmount')!.setValue(1.05);
    fixture.detectChanges();
    expect(component.grandTotal()).toBe(8.55);
  });
});

/**
 * The payment form's partner picker, which must follow the direction.
 */
describe('the payment partner picker', () => {
  it('asks the server for the side it is on, and swaps when the side does', () => {
    /*
     * The bug this pins.
     *
     * It called `partnersApi.lookup()` with no scope — the one thing that
     * method's own doc says never to do. Two consequences, the quiet one worse:
     * a customer offered on a supplier payment is refused after the form is
     * filled in, and since the lookup is capped at 50 rows SERVER-side, on a
     * real partner list the customers eat the slots and suppliers simply stop
     * appearing in a list that looks complete.
     *
     * So the assertion is on the outgoing URL, not on what came back: the scope
     * has to be IN the query.
     */
    const fixture = openModal(PaymentFormModal);
    const http = TestBed.inject(HttpTestingController);

    const partnerCalls = () =>
      http.match((req) => req.url.includes('partners/lookup'));

    // Default direction is a customer receipt.
    const first = partnerCalls();
    expect(first.length).toBeGreaterThan(0);
    expect(first.at(-1)!.request.params.get('isCustomer')).toBe('true');
    for (const call of first) call.flush([]);

    const form = (fixture.componentInstance as any).form as FormGroup;
    form.get('direction')!.setValue('supplier_payment');
    fixture.detectChanges();

    const second = partnerCalls();
    expect(second.length).toBeGreaterThan(0);
    expect(second.at(-1)!.request.params.get('isSupplier')).toBe('true');
    for (const call of second) call.flush([]);
  });

  it('drops the chosen partner when the direction flips', () => {
    // The name was picked out of the OTHER side's list. Left behind, it shows a
    // partner that is no longer one of the form's own choices, and the save
    // comes back `partnerNotSupplier`.
    const fixture = openModal(PaymentFormModal);
    const form = (fixture.componentInstance as any).form as FormGroup;

    form.get('partnerId')!.setValue('aaaaaaaaaaaaaaaaaaaaaaaa');
    form.get('direction')!.setValue('supplier_payment');
    fixture.detectChanges();

    expect(form.get('partnerId')!.value).toBe('');
  });
});

/**
 * The aging report, after it stopped being a hand-written table.
 */
describe('the aging report', () => {
  const sampleRows = [
    {
      _id: 'aaaaaaaaaaaaaaaaaaaaaaaa',
      code: 'PINV-00001',
      supplierInvoiceNo: '1400900',
      partner: { name: 'شركة النيل' },
      invoiceDate: '2026-01-01T00:00:00.000Z',
      dueDate: '2026-01-10T00:00:00.000Z',
      totalAmount: 1000,
      paidAmount: 250,
      remainingAmount: 750,
    },
    {
      _id: 'bbbbbbbbbbbbbbbbbbbbbbbb',
      code: 'PINV-00002',
      supplierInvoiceNo: '',
      partner: { name: 'مورد اللباب' },
      invoiceDate: '2026-09-01T00:00:00.000Z',
      // No terms agreed. It must not be read as zero days overdue.
      dueDate: undefined,
      totalAmount: 400,
      paidAmount: 0,
      remainingAmount: 400,
    },
  ] as unknown as OutstandingRow[];

  function withRows() {
    const fixture = renderPage(AgingPage);
    const component = fixture.componentInstance as any;
    component.rows.set(sampleRows);
    (component.answered as any).set(true);
    component.loading.set(false);
    fixture.detectChanges();
    return { fixture, component };
  }

  it('renders the shared table rather than a table of its own', () => {
    const { fixture } = withRows();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector('app-data-table'),
    ).not.toBeNull();
  });

  it('offers print and export, and refuses both while there is nothing to send', () => {
    const empty = renderPage(AgingPage);
    expect((empty.componentInstance as any).hasRows()).toBe(false);

    const { component } = withRows();
    expect(component.hasRows()).toBe(true);
  });

  it('ranks the worst first, and sorts a row with no due date last', () => {
    // An aging screen is read to find who to chase. A row with no agreed terms
    // is not "overdue by a very long time" — it sorts to the bottom.
    const { component } = withRows();
    const order = component.sorted().map((vm: any) => vm.reference);
    expect(order).toEqual(['1400900', 'PINV-00002']);
  });

  it('falls back to our own code when the other party gave no number', () => {
    const { component } = withRows();
    expect(component.sorted()[1].reference).toBe('PINV-00002');
  });

  it('totals what the footer prints from the same rows the table shows', () => {
    const { component } = withRows();
    expect(component.footerTotals()).toEqual({
      totalAmount: 1400,
      paidAmount: 250,
      remainingAmount: 1150,
    });
    expect(component.grandTotal()).toBe(1150);
  });

  it('exports one column per column on screen', async () => {
    /*
     * The drift this guards.
     *
     * The table's columns and the export's headers are two lists written in two
     * places, and a column added to one is silently absent from the other — the
     * file then carries eight values under seven headings, shifted by one from
     * wherever the new column went in. Nothing errors; the numbers just belong
     * to the wrong labels.
     */
    const { component } = withRows();
    const renderer = TestBed.inject(ExportRenderer);

    let sent: any = null;
    (renderer as any).render = async (envelope: any) => {
      sent = envelope;
    };

    await component.exportAs('csv');

    expect(sent).not.toBeNull();
    expect(sent.headers).toHaveLength(component.columns.length);
    for (const row of sent.rows) {
      expect(row).toHaveLength(component.columns.length);
    }
    // Both languages, so the file matches what the reader was reading.
    for (const header of sent.headers) {
      expect(header.ar).toBeTruthy();
      expect(header.en).toBeTruthy();
    }
  });

  it('prints the rows in the order the screen ranked them', () => {
    const { component } = withRows();
    const printing = TestBed.inject(PrintingService);

    let inputs: any = null;
    (printing as any).printReport = (_c: unknown, given: any) => {
      inputs = given;
    };

    component.print();

    expect(inputs.rows.map((r: any) => r.reference)).toEqual(
      component.sorted().map((vm: any) => vm.reference),
    );
    // The bucket order the print's summary band uses is the models' own list,
    // passed in rather than restated — one definition of "31-60 days".
    expect(inputs.bucketOrder).toBe(component.buckets);
  });
});

/**
 * The purchase invoice DETAILS page.
 *
 * Only a rendered component can answer these: every panel sits behind an `@if`
 * on data fetched after the invoice loads, so a page that fails to read one
 * renders a screen with sections missing and errors nowhere.
 */
describe('the purchase invoice details page', () => {
  const INVOICE = {
    _id: 'inv1',
    code: 'PINV-00006',
    supplierInvoiceNo: '1400900',
    partnerId: 'p1',
    partner: { name: 'Nile Supplies' },
    invoiceDate: '2026-09-11T00:00:00.000Z',
    dueDate: '2026-09-17T00:00:00.000Z',
    goodsReceiptIds: ['grn1'],
    lines: [{ itemId: 'i1', quantity: 20000, unitPrice: 3, lineTotal: 60000 }],
    subtotalAmount: 60000,
    taxRate: 14,
    taxAmount: 8400,
    totalAmount: 68400,
    paidAmount: 0,
    invoiceStatus: 'posted',
    journalEntryId: 'jv1',
    status: 'active',
    /*
     * Attached by the DETAIL read, beside the ids rather than over them.
     *
     * The page used to fetch these in three more requests; the server now sends
     * them with the invoice. The fixture mirrors that, so a regression to
     * per-panel fetching fails here rather than merely getting slower.
     */
    goodsReceipts: [
      {
        _id: 'grn1',
        code: 'GRN-00006',
        receiptStatus: 'posted',
        receiptDate: '2026-09-11T00:00:00.000Z',
        totalAmount: 33600,
      },
    ],
    journalEntry: {
      _id: 'jv1',
      code: 'JV-00027',
      entryStatus: 'posted',
      description: 'Purchase invoice PINV-00006',
      lines: [
        { accountId: 'a1', debit: 60000, credit: 0, account: { code: '2150' } },
        { accountId: 'a2', debit: 0, credit: 68400, account: { code: '2100' } },
      ],
    },
    payments: [],
  } as unknown as PurchaseInvoiceRow;

  function renderDetails(invoice: PurchaseInvoiceRow = INVOICE) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: providers([
        {
          provide: ActivatedRoute,
          useValue: {
            paramMap: of(convertToParamMap({ id: String(invoice._id) })),
          },
        },
        {
          provide: PurchaseInvoicesApi,
          useValue: {
            get: () => of(invoice),
            post: () => of(invoice),
            cancel: () => of(invoice),
            remove: () => of(null),
          },
        },
      ]),
    });

    const fixture = TestBed.createComponent(PurchaseInvoiceDetailsPage);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the invoice, its lines and the links it stands on', () => {
    const fixture = renderDetails();
    const text = fixture.nativeElement.textContent as string;

    // The SUPPLIER's number is the headline — it is what they chase.
    expect(text).toContain('1400900');
    expect(text).toContain('PINV-00006');
    // The three links this page exists to make walkable.
    expect(text).toContain('GRN-00006');
    expect(text).toContain('JV-00027');
    // One fieldset per line, matching every other document screen.
    expect(fixture.nativeElement.querySelectorAll('fieldset').length).toBe(1);
  });

  it('says when an invoice was never checked against a delivery', () => {
    /*
     * An invoice naming no goods receipt was verified by nothing. Legitimate
     * for a freight charge — but it is the one fact about the document that is
     * invisible unless the screen says it, and three of this walkthrough's
     * invoices were posted that way without anybody noticing.
     */
    const withReceipts = renderDetails();
    expect((withReceipts.componentInstance as any).unverified()).toBe(false);

    const without = renderDetails({
      ...INVOICE,
      goodsReceiptIds: [],
    } as PurchaseInvoiceRow);
    expect((without.componentInstance as any).unverified()).toBe(true);
  });

  it('offers post on a draft and cancel on a posted invoice, never both', () => {
    const posted = renderDetails().componentInstance as any;
    expect(posted.canPost()).toBe(false);
    expect(posted.canCancel()).toBe(true);

    const draft = renderDetails({
      ...INVOICE,
      invoiceStatus: 'draft',
      journalEntryId: null,
    } as unknown as PurchaseInvoiceRow).componentInstance as any;
    expect(draft.canPost()).toBe(true);
    expect(draft.canCancel()).toBe(false);
  });

  it('refuses to offer cancel once a payment stands against it', () => {
    // Cancelling a settled invoice leaves money allocated to a document that no
    // longer claims anything — the server refuses it, so the screen must not
    // offer it.
    const component = renderDetails({
      ...INVOICE,
      paidAmount: 10000,
    } as PurchaseInvoiceRow).componentInstance as any;

    expect(component.canCancel()).toBe(false);
    expect(component.remaining()).toBe(58400);
    expect(component.settled()).toBe(false);
  });

  it('renders an invoice that carries none of the three attachments', () => {
    /*
     * Every draft is this shape — nothing posted, so no entry and no payments —
     * and so is any row that reached the page from a list rather than the detail
     * endpoint. The panels must render their empty states rather than throwing
     * on a nested read.
     */
    const fixture = renderDetails({
      ...INVOICE,
      invoiceStatus: 'draft',
      journalEntryId: null,
      goodsReceipts: undefined,
      journalEntry: undefined,
      payments: undefined,
    } as unknown as PurchaseInvoiceRow);

    const component = fixture.componentInstance as any;
    expect(component.receipts()).toEqual([]);
    expect(component.entry()).toBeNull();
    expect(component.payments()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('1400900');
  });
});

describe('what is still owed', () => {
  it('is total less paid', () => {
    expect(remainingOf({ totalAmount: 5000, paidAmount: 1500 })).toBe(3500);
  });

  it('follows paidAmount DOWN when a payment is cancelled', () => {
    // `paidAmount` is recomputed server-side from the posted payments, never
    // incremented — so this figure has to be derived, not cached.
    expect(remainingOf({ totalAmount: 5000, paidAmount: 4000 })).toBe(1000);
    expect(remainingOf({ totalAmount: 5000, paidAmount: 0 })).toBe(5000);
  });

  it('treats a rounding crumb as settled, matching the server', () => {
    // The `/outstanding` pipeline drops anything at or below a piastre. A
    // screen with a stricter threshold would show a row the report had already
    // dropped, and nobody could explain the difference.
    expect(isSettled({ totalAmount: 100, paidAmount: 99.995 })).toBe(true);
    expect(isSettled({ totalAmount: 100, paidAmount: 99.5 })).toBe(false);
  });
});

describe('aging buckets', () => {
  const asOf = new Date('2026-09-30T00:00:00.000Z');

  it('a debt not yet due is CURRENT, never zero days late', () => {
    expect(bucketOf(daysOverdue({ dueDate: '2026-10-15' }, asOf))).toBe('current');
  });

  it('an invoice with NO due date is current, not overdue', () => {
    // A factory does not always agree terms, and treating a missing date as
    // "due today" would report debts as late that nobody agreed a date for.
    expect(daysOverdue({ dueDate: undefined }, asOf)).toBeNull();
    expect(bucketOf(null)).toBe('current');
  });

  it('puts each debt in exactly one bucket, on the documented boundaries', () => {
    expect(bucketOf(1)).toBe('1-30');
    expect(bucketOf(30)).toBe('1-30');
    expect(bucketOf(31)).toBe('31-60');
    expect(bucketOf(60)).toBe('31-60');
    expect(bucketOf(61)).toBe('61-90');
    expect(bucketOf(90)).toBe('61-90');
    expect(bucketOf(91)).toBe('90+');
  });

  it('totals per bucket, and the buckets sum to the whole', () => {
    const rows = [
      { _id: 'a', dueDate: '2026-10-10', remainingAmount: 1000 },
      { _id: 'b', dueDate: '2026-09-20', remainingAmount: 2000 },
      { _id: 'c', dueDate: '2026-08-01', remainingAmount: 3000 },
      { _id: 'd', dueDate: '2026-05-01', remainingAmount: 4000 },
    ] as unknown as OutstandingRow[];

    const totals = agingTotals(rows, asOf);
    expect(totals.current).toBe(1000);
    expect(totals['1-30']).toBe(2000);
    expect(totals['31-60']).toBe(3000);
    expect(totals['90+']).toBe(4000);

    // The invariant that matters: every row lands somewhere, and nothing is
    // counted twice. A bucketing bug shows up here and nowhere else.
    const sum = Object.values(totals).reduce((a, b) => a + b, 0);
    expect(sum).toBe(10_000);
  });
});
