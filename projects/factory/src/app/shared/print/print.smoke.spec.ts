import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { CompanyProfilePage } from '../../modules/settings/company/company-profile-page';
import { DeliveryNotePrint } from './documents/delivery-note-print';
import { ExpensePrint } from './documents/expense-print';
import { GoodsReceiptPrint } from './documents/goods-receipt-print';
import { PaymentPrint } from './documents/payment-print';
import { PurchaseInvoicePrint } from './documents/purchase-invoice-print';
import { PurchaseOrderPrint } from './documents/purchase-order-print';
import { MaintenanceOrderPrint } from './documents/maintenance-order-print';
import { SalesOrderPrint } from './documents/sales-order-print';
import { SalesInvoicePrint } from './documents/sales-invoice-print';
import { SupplierQualityPrint } from './documents/supplier-quality-print';
import { TransferPrint } from './documents/transfer-print';

/**
 * Every printed document renders, with a record and without one.
 *
 * ## Rendering is the only check that catches this class of bug
 *
 * A bad binding in a template compiles, passes `ng build`, and then throws
 * while rendering — which for a print job means the dialog opens on a blank
 * page with nothing in the console anybody was watching. Nine components were
 * written in one sitting from one shape, so a mistake in one is a mistake in
 * all nine; they are all covered here for that reason, not for completeness.
 *
 * ## Each is rendered TWICE: full, and nearly empty
 *
 * The empty pass is the one that earns its place. Every document omits absent
 * fields rather than printing labelled blanks, and `@if (x)` guards are exactly
 * where an undefined nested property throws. A factory on its first day has no
 * logo, no tax number, no partner address and no allocations — and that is when
 * somebody prints their first invoice.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function providers() {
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
  ] as any[];
}

/** Renders one document with `doc` set, and asserts it did not throw. */
function renderDoc(component: Type<unknown>, doc: unknown) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers() });
  const fixture = TestBed.createComponent(component);
  fixture.componentRef.setInput('doc', doc);
  fixture.detectChanges();
  return fixture;
}

const partner = {
  _id: 'p1',
  code: 'PRT-001',
  name: 'Acme',
  address: '12 Mill Road',
  city: 'Cairo',
  phone: '+20 100',
  taxNumber: '100-200-300',
};

const item = {
  _id: 'i1',
  code: 'ITM-001',
  name: { ar: 'ورق', en: 'Paper' },
  baseUomId: { _id: 'u1', code: 'KG', name: { ar: 'كجم', en: 'kg' } },
};

/** A full record and a bare one, per document. */
const CASES: [string, Type<unknown>, unknown, unknown][] = [
  [
    'sales invoice',
    SalesInvoicePrint,
    {
      _id: '1', code: 'SINV-1', invoiceDate: '2026-01-01', dueDate: '2026-02-01',
      invoiceStatus: 'posted', partner, reference: 'PO-9', notes: 'thanks',
      subtotalAmount: 1000, taxAmount: 140, taxRate: 14, totalAmount: 1140, paidAmount: 500,
      lines: [{ itemId: 'i1', quantity: 10, unitPrice: 100, lineTotal: 1000, item }],
    },
    { _id: '1', code: 'SINV-2', invoiceStatus: 'draft', subtotalAmount: 0, taxAmount: 0, totalAmount: 0, paidAmount: 0, lines: [] },
  ],
  [
    'purchase invoice',
    PurchaseInvoicePrint,
    {
      _id: '1', code: 'PINV-1', supplierInvoiceNo: 'S-77', invoiceDate: '2026-01-01',
      invoiceStatus: 'posted', partner, subtotalAmount: 1000, taxAmount: 140, taxRate: 14,
      totalAmount: 1140, paidAmount: 0,
      lines: [{ itemId: 'i1', quantity: 5, unitPrice: 200, lineTotal: 1000, item }],
    },
    { _id: '1', code: 'PINV-2', supplierInvoiceNo: '', invoiceStatus: 'draft', subtotalAmount: 0, taxAmount: 0, totalAmount: 0, paidAmount: 0, lines: [] },
  ],
  [
    'receipt',
    PaymentPrint,
    {
      _id: '1', code: 'PAY-1', direction: 'customer_receipt', paymentDate: '2026-01-01',
      paymentStatus: 'posted', method: 'cash', amount: 3000, partner, instrumentNo: 'CHQ-1',
      allocations: [{ salesInvoiceId: 'x', amount: 3000, document: { kind: 'sales_invoice', code: 'SINV-1' } }],
    },
    { _id: '1', code: 'PAY-2', direction: 'supplier_payment', paymentStatus: 'draft', method: 'cash', amount: 0, allocations: [] },
  ],
  [
    'expense voucher',
    ExpensePrint,
    {
      _id: '1', code: 'EXP-1', expenseDate: '2026-01-01', expenseStatus: 'posted',
      settlement: 'paid', payeeName: 'The gate man', subtotalAmount: 500, taxAmount: 70,
      totalAmount: 570,
      lines: [{ categoryId: 'c1', amount: 500, description: 'repair', category: { _id: 'c1', code: 'EXC-1', name: { ar: 'صيانة', en: 'Repairs' } } }],
    },
    { _id: '1', code: 'EXP-2', expenseStatus: 'draft', settlement: 'on_credit', subtotalAmount: 0, taxAmount: 0, totalAmount: 0, lines: [] },
  ],
  [
    'transfer',
    TransferPrint,
    {
      _id: '1', code: 'TRF-1', transferDate: '2026-01-01', transferStatus: 'posted',
      amount: 5000, feeAmount: 25, instrumentNo: 'W-1',
      fromTreasuryAccount: { _id: 'a', code: 'CASH', name: { ar: 'الخزنة', en: 'Cash' } },
      toTreasuryAccount: { _id: 'b', code: 'BANK', name: { ar: 'البنك', en: 'Bank' } },
    },
    { _id: '1', code: 'TRF-2', transferStatus: 'draft', amount: 0, feeAmount: 0 },
  ],
  [
    'delivery note',
    DeliveryNotePrint,
    {
      _id: '1', code: 'DN-1', deliveryDate: '2026-01-01', deliveryStatus: 'posted',
      partner, vehicleNo: 'ABC-1', driverName: 'Ali', netWeight: 12000,
      deliveryAddress: 'Gate 3', receivedByName: 'Sami', totalAmount: 0,
      lines: [{ itemId: 'i1', quantity: 10, lineTotal: 0, item }],
    },
    { _id: '1', code: 'DN-2', deliveryStatus: 'draft', netWeight: 0, totalAmount: 0, lines: [] },
  ],
  [
    'purchase order',
    PurchaseOrderPrint,
    {
      _id: '1', code: 'PO-1', orderDate: '2026-01-01', expectedDate: '2026-02-01',
      orderStatus: 'approved', partner, totalAmount: 1000,
      warehouse: { _id: 'w', code: 'WH', name: { ar: 'مخزن', en: 'Store' } },
      lines: [{ itemId: 'i1', quantity: 10, unitPrice: 100, item }],
    },
    { _id: '1', code: 'PO-2', orderStatus: 'draft', totalAmount: 0, lines: [] },
  ],
  [
    'sales order',
    SalesOrderPrint,
    {
      _id: '1', code: 'SO-1', orderDate: '2026-01-01', requiredDate: '2026-01-12',
      orderStatus: 'approved', partner, totalAmount: 19800,
      warehouse: { _id: 'w', code: 'WH-FG', name: { ar: 'تام', en: 'Finished goods' } },
      deliveryTerms: 'تسليم مخازن العميل', paymentTerms: 'آجل 30 يوم',
      lines: [{ itemId: 'i1', quantity: 1000, unitPrice: 19.8, lineTotal: 19800, width: 1250, deliveredQuantity: 0, item }],
    },
    { _id: '1', code: 'SO-2', orderStatus: 'draft', totalAmount: 0, lines: [] },
  ],
  [
    'maintenance order',
    MaintenanceOrderPrint,
    {
      _id: '1', code: 'MO-1', maintenanceStatus: 'completed', maintenanceType: 'corrective',
      priority: 'high', description: 'Bearing noise on the press',
      scheduledFor: '2026-01-01T08:00:00', completedAt: '2026-01-01T13:30:00',
      machine: { _id: 'm', code: 'M-PM-01', name: { ar: 'ماكينة الورق', en: 'Paper machine' } },
      workPerformed: 'Replaced the bearing and re-aligned',
      labourHours: 5, labourRate: 120, externalCost: 0, partsCost: 14500,
      parts: [{ itemId: 'i1', quantity: 1, warehouseId: 'w', unitCost: 14500, item }],
    },
    { _id: '1', code: 'MO-2', maintenanceStatus: 'draft', maintenanceType: 'preventive', priority: 'low', description: '', labourHours: 0, labourRate: 0, externalCost: 0, partsCost: 0, parts: [] },
  ],
  [
    'goods receipt',
    GoodsReceiptPrint,
    {
      _id: '1', code: 'GR-1', receiptDate: '2026-01-01', receiptStatus: 'posted',
      partner, vehicleNo: 'XYZ-9', driverName: 'Omar',
      grossWeight: 20000, tareWeight: 8000, netWeight: 12000,
      weighInAt: '2026-01-01T08:00:00', weighOutAt: '2026-01-01T09:00:00',
      purchaseOrder: { _id: 'o', code: 'PO-1', orderStatus: 'approved' },
      totalAmount: 0,
      lines: [{ itemId: 'i1', receivedQuantity: 100, rejectedQuantity: 5, acceptedQuantity: 95, deductionQuantity: 0, unitPrice: 0, lineTotal: 0, warehouseId: 'w', supplierLotNo: 'L-1', item }],
    },
    { _id: '1', code: 'GR-2', receiptStatus: 'draft', netWeight: 0, totalAmount: 0, lines: [] },
  ],
];

describe('every printed document renders', () => {
  for (const [name, component, full] of CASES) {
    it(`renders a full ${name}`, () => {
      expect(renderDoc(component, full)).toBeTruthy();
    });
  }
});

describe('every printed document survives a nearly empty record', () => {
  /*
   * The pass that matters. A factory on its first day has no logo, no tax
   * number, no partner address and no lines — and that is exactly when somebody
   * prints their first document.
   */
  for (const [name, component, , bare] of CASES) {
    it(`renders a bare ${name} without throwing`, () => {
      expect(renderDoc(component, bare)).toBeTruthy();
    });
  }
});

describe('the company profile screen renders', () => {
  it('opens without a profile loaded', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: providers() });
    const fixture = TestBed.createComponent(CompanyProfilePage);
    fixture.detectChanges();
    expect(fixture).toBeTruthy();
  });
});

describe('the print translations are complete in BOTH locales', () => {
  /*
   * Half-translated is the failure that survives review, because the reviewer
   * reads one language. Extends the guard `shared/barcode/lot-label.spec.ts`
   * established.
   */
  const flatten = (obj: Record<string, unknown>, prefix = ''): string[] =>
    Object.entries(obj).flatMap(([key, value]) =>
      value && typeof value === 'object'
        ? flatten(value as Record<string, unknown>, `${prefix}${key}.`)
        : [`${prefix}${key}`],
    );

  // Imported, not read off disk: the bundle is what the app ships, and a path
  // that stopped resolving would make this file pass while checking nothing.
  const ar = arBundle as any;
  const en = enBundle as any;

  it('declares a `factory.print` block in both', () => {
    expect(ar.factory.print).toBeTruthy();
    expect(en.factory.print).toBeTruthy();
  });

  it('declares the SAME print keys in both', () => {
    expect(flatten(ar.factory.print).sort()).toEqual(
      flatten(en.factory.print).sort(),
    );
  });

  it('declares the SAME company-profile keys in both', () => {
    expect(flatten(ar.factory.companyProfile).sort()).toEqual(
      flatten(en.factory.companyProfile).sort(),
    );
  });

  it('carries every key the documents actually ask for', () => {
    // Named rather than scraped: a scrape that silently matched nothing would
    // pass while testing precisely nothing.
    const required = [
      'salesInvoice', 'purchaseInvoice', 'receiptVoucher', 'paymentVoucher',
      'expenseVoucher', 'transferVoucher', 'deliveryNote', 'purchaseOrder',
      'goodsReceipt', 'action', 'taxNumber', 'billTo', 'supplier', 'paidTo',
      'receivedFrom', 'deliverTo', 'item', 'quantity', 'received', 'rejected',
      'accepted', 'subtotal', 'tax', 'total', 'cancelled', 'reversed',
      'notApproved', 'notPosted', 'baseCurrency',
    ];
    for (const key of required) {
      expect(ar.factory.print[key], `ar factory.print.${key}`).toBeTruthy();
      expect(en.factory.print[key], `en factory.print.${key}`).toBeTruthy();
    }
  });

  it('carries the settled-kind labels the receipt reads at runtime', () => {
    // Built as `'factory.print.settledKind.' + kind`, so no compiler sees it.
    for (const kind of ['sales_invoice', 'purchase_invoice', 'expense']) {
      expect(ar.factory.print.settledKind[kind]).toBeTruthy();
      expect(en.factory.print.settledKind[kind]).toBeTruthy();
    }
  });

  it('carries the settlement labels the expense voucher reads at runtime', () => {
    // `'factory.settlement.' + settlement` — and the key group is `settlement`,
    // NOT `expenseSettlement`, which is what this first shipped as.
    for (const s of ['paid', 'on_credit']) {
      expect(ar.factory.settlement[s]).toBeTruthy();
      expect(en.factory.settlement[s]).toBeTruthy();
    }
  });

  it('carries the payment-method labels the receipt reads at runtime', () => {
    for (const m of ['cash', 'bank_transfer', 'cheque', 'offset']) {
      expect(ar.factory.paymentMethod[m]).toBeTruthy();
      expect(en.factory.paymentMethod[m]).toBeTruthy();
    }
  });
});

/**
 * The supplier quality REPORT, on the same letterhead as the documents.
 *
 * It is the odd one out — handed rows rather than a record fetched by id,
 * because a report has no id — so it renders through a different input and is
 * worth its own pass. The first version of it printed a bare template with no
 * letterhead and no print styling at all, which is the failure this covers.
 */
describe('the supplier quality report prints', () => {
  const ROW = {
    partnerId: 'p1',
    name: 'Yard Co',
    receiptCount: 4,
    received: 80000,
    deducted: 3000,
    rejected: 400,
    accepted: 76600,
    rejectionRate: 0.5,
    value: 240000,
  };

  function renderReport(rows: unknown[], period = '') {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: providers() });
    const fixture = TestBed.createComponent(SupplierQualityPrint);
    fixture.componentRef.setInput('rows', rows);
    fixture.componentRef.setInput('period', period);
    fixture.detectChanges();
    return fixture;
  }

  it('renders with rows and a period', () => {
    const fixture = renderReport([ROW, { ...ROW, partnerId: 'p2', name: 'Baled Ltd' }],
      '2026-09-01 → 2026-09-30');
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('Yard Co');
    expect(text).toContain('2026-09-01');
  });

  /**
   * The empty pass, which is the one that earns its place here too.
   *
   * A range with no receipts is an ordinary answer, and the totals row divides
   * by the received weight — so this is where a NaN would reach paper.
   */
  it('renders an empty period without printing NaN', () => {
    const fixture = renderReport([]);
    const text = fixture.nativeElement.textContent as string;

    expect(text).not.toContain('NaN');
    expect(text).toContain('0.00%');
  });

  /** Its own totals, so the footer cannot disagree with the rows above it. */
  it('sums the rows it was given', () => {
    const fixture = renderReport([ROW, { ...ROW, partnerId: 'p2', received: 20000, value: 60000 }]);
    const totals = (fixture.componentInstance as any).totals();

    expect(totals.received).toBe(100000);
    expect(totals.value).toBe(300000);
  });
});
