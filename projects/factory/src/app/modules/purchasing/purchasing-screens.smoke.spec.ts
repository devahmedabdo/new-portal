import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Validators } from '@angular/forms';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ItemsApi } from '../inventory/data-access/inventory.api';
import {
  GoodsReceiptsApi,
  PartnersApi,
  PurchaseOrdersApi,
} from './data-access/purchasing.api';
import { GoodsReceiptRow, PurchaseOrderRow } from './data-access/purchasing.models';
import { GoodsReceiptDetailsPage } from './goods-receipts/goods-receipt-details-page';
import { GoodsReceiptFormModal } from './goods-receipts/goods-receipt-form-modal';
import { PurchaseOrderDetailsPage } from './purchase-orders/purchase-order-details-page';
import { PurchaseOrderFormModal } from './purchase-orders/purchase-order-form-modal';

/**
 * Do the purchasing screens render?
 *
 * ## Why this exists
 *
 * This phase moved an order and a receipt out of their modals and onto pages,
 * and both pages carry the pieces that fail at RENDER time and pass every other
 * check: `provideFormStore` reading `ActivatedRoute.paramMap`, `sa-column` cells
 * that only get their row as template context, a `formArrayName` grid, and
 * content projected on `modalFooter`.
 *
 * The receipt page carries something else worth pinning: the weighbridge
 * cross-check and the four-quantity arithmetic. Both are derived from a mirrored
 * form value, and a `computed` reading `lines.controls` directly is evaluated
 * once and never again — which is the bug that shipped on the item page in this
 * same refactor.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const GRANTS: Record<string, boolean> = {
  'erp_purchase_orders:view': true,
  'erp_purchase_orders:create': true,
  'erp_purchase_orders:update': true,
  'erp_purchase_orders:delete': true,
  'erp_purchase_orders:approve': true,
  'erp_goods_receipts:view': true,
  'erp_goods_receipts:create': true,
  'erp_goods_receipts:update': true,
  'erp_goods_receipts:delete': true,
  'erp_goods_receipts:post': true,
};

const BASE = () => [
  provideZonelessChangeDetection(),
  ...provideSpaceUiTesting(),
  provideTransloco({
    config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
    loader: EchoLoader,
  }),
  provideHttpClient(),
  provideHttpClientTesting(),
  provideRouter([]),
];

const DIALOG = (data: Record<string, unknown>) => [
  { provide: DIALOG_DATA, useValue: data },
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

const SUPPLIERS = [{ _id: 'p1', label: 'Yard Co', paymentTermDays: 30 }];
const ITEM = { _id: 'i1', code: 'RM-OCC', name: { ar: 'مخلفات', en: 'OCC' } };

function order(extra: Record<string, unknown> = {}): PurchaseOrderRow {
  return {
    _id: 'o1',
    code: 'PO-00042',
    partnerId: 'p1',
    partner: { _id: 'p1', code: 'SUP-1', name: 'Yard Co' },
    orderDate: '2026-09-01T00:00:00',
    expectedDate: '2026-09-10T00:00:00',
    orderStatus: 'draft',
    lines: [
      {
        itemId: 'i1',
        // Attached by the DETAIL read, beside the untouched id — the record
        // view reads the code off this rather than fetching the item again.
        item: ITEM,
        quantity: 400000,
        unitPrice: 3.15,
        lineTotal: 1260000,
        receivedQuantity: 0,
      },
    ],
    totalAmount: 1260000,
    status: 'active',
    ...extra,
  } as PurchaseOrderRow;
}

function receipt(extra: Record<string, unknown> = {}): GoodsReceiptRow {
  return {
    _id: 'r1',
    code: 'GR-00007',
    partnerId: 'p1',
    partner: { _id: 'p1', code: 'SUP-1', name: 'Yard Co' },
    receiptDate: '2026-09-02T00:00:00',
    receiptStatus: 'draft',
    vehicleNo: '4412',
    grossWeight: 32000,
    tareWeight: 12000,
    netWeight: 20000,
    lines: [
      {
        itemId: 'i1',
        receivedQuantity: 20000,
        deductionQuantity: 500,
        rejectedQuantity: 0,
        acceptedQuantity: 19500,
        unitPrice: 3.15,
        lineTotal: 61425,
        warehouseId: 'w1',
      },
    ],
    totalAmount: 61425,
    status: 'active',
    ...extra,
  } as GoodsReceiptRow;
}

// ── the create modals ───────────────────────────────────────────────────────

describe('the purchasing create modals open', () => {
  function openModal(component: any, data: Record<string, unknown>) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...BASE(),
        ...DIALOG(data),
        { provide: PartnersApi, useValue: { suppliers: () => of(SUPPLIERS) } },
        {
          provide: PurchaseOrdersApi,
          useValue: { get: () => of(order()) },
        },
        { provide: ItemsApi, useValue: { get: () => of(ITEM) } },
      ] as any[],
    });

    const fixture = TestBed.createComponent(component);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the purchase order form', () => {
    const fixture = openModal(PurchaseOrderFormModal, { value: 'new' });
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('sa-modal-shell [modalFooter]')).not.toBeNull();
  });

  it('renders the goods receipt form', () => {
    const fixture = openModal(GoodsReceiptFormModal, { value: 'new' });
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('sa-modal-shell [modalFooter]')).not.toBeNull();
  });

  /**
   * `?fromOrder=` is the *Receive* action on an approved order.
   *
   * It fills in who is delivering and against what — the two things that ARE
   * known at the barrier — and nothing about the load.
   */
  it('pre-fills a receipt from an order', () => {
    const fixture = openModal(GoodsReceiptFormModal, { value: 'new', fromOrder: 'o1' });
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(form.get('partnerId').value).toBe('p1');
    expect(form.get('purchaseOrderId').value).toBe('o1');
  });

  /**
   * THE rule this modal now rests on: it does not describe the load.
   *
   * It used to ask for one item, one quantity and one warehouse, so a lorry
   * carrying four grades got a receipt with an invented first line that
   * somebody then had to correct. Nobody has sorted the load at the barrier.
   *
   * Pinned as the ABSENCE of the controls, because re-adding one is exactly how
   * this would come back — and it would come back looking like a convenience.
   */
  it('asks nothing about the load', () => {
    const fixture = openModal(GoodsReceiptFormModal, { value: 'new' });
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(form.get('itemId')).toBeNull();
    expect(form.get('receivedQuantity')).toBeNull();
    expect(form.get('warehouseId')).toBeNull();
  });

  /**
   * Citing a gate ticket — what stops four figures being typed a second time.
   *
   * The COPY itself is the server's: the plate, both weights and both times are
   * taken off the ticket and anything sent for them is discarded, because a
   * client that could type over the figure a supplier is paid on is exactly the
   * arrangement this replaced. So what is pinned here is the screen's half —
   * the ticket is offered legibly, picking one suggests its net, and a quantity
   * the operator has already agreed is left alone.
   */
  describe('the weighing ticket', () => {
    const TICKET: any = {
      _id: 'wt1',
      code: 'WT-00007',
      ticketStatus: 'closed',
      direction: 'inbound',
      vehiclePlate: 'AB-1234',
      netWeight: 20448,
      weightUnit: 'KG',
      firstWeight: { value: 20648, unit: 'KG', at: '2026-09-10T08:00:00', capturedManually: false },
      secondWeight: { value: 200, unit: 'KG', at: '2026-09-10T09:30:00', capturedManually: false },
    };

    const open = () =>
      openModal(GoodsReceiptFormModal, { value: 'new' }).componentInstance as any;

    /*
     * Two trucks from one supplier on one morning are indistinguishable by
     * ticket code alone, and picking the wrong one puts another load's weight
     * on this receipt.
     */
    it('names the plate and the net, so two trucks are told apart', () => {
      const label = open().ticketLabel(TICKET);

      expect(label).toContain('AB-1234');
      expect(label).toContain('20448');
    });

    /**
     * Picking a ticket SHOWS its figures and writes no quantity.
     *
     * There is no line on this form to write one into any more. The net is not
     * the received quantity in general either — a load arriving wet is received
     * at its net and then deducted for moisture, and that is agreed on the
     * receipt's own page where the lines live.
     */
    it('shows the weighing without writing a quantity', () => {
      const c = open();
      c.onTicketChange(TICKET);

      expect(c.chosenTicket()?.netWeight).toBe(20448);
      expect(c.form.get('receivedQuantity')).toBeNull();
    });

    it('clears the summary when the ticket is unpicked', () => {
      const c = open();
      c.onTicketChange(TICKET);
      expect(c.chosenTicket()).not.toBeNull();

      c.onTicketChange(null);
      expect(c.chosenTicket()).toBeNull();
    });

    /*
     * The control exists and carries the id. Without it the picker would look
     * right, submit nothing, and the receipt would silently be an unweighed
     * one — the failure this whole link exists to remove, restored.
     */
    it('carries the ticket id on the form', () => {
      const c = open();
      c.form.patchValue({ weighingTicketId: 'wt1' });

      expect(c.form.get('weighingTicketId').value).toBe('wt1');
    });
  });
});

// ── the detail pages ────────────────────────────────────────────────────────

function renderOrderPage(row: PurchaseOrderRow) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: PurchaseOrdersApi,
        useValue: {
          get: (): Observable<PurchaseOrderRow> => of(row),
          update: () => of(row),
          approve: () => of(row),
          cancel: () => of(row),
          recalculate: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: PartnersApi, useValue: { suppliers: () => of(SUPPLIERS) } },
      { provide: ItemsApi, useValue: { get: () => of(ITEM) } },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(PurchaseOrderDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the purchase order detail page renders', () => {
  it('renders a draft as an editable form with its line grid', () => {
    const fixture = renderOrderPage(order());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('PO-00042');
    expect(text).toContain('Yard Co');

    // The line grid is CSS grid rather than a `<table>`, so this asserts on
    // what a line row actually is: a `formGroupName`-bound row inside the
    // `lines` array, carrying its item picker.
    const rows = fixture.nativeElement.querySelectorAll(
      'div[formArrayName="lines"] > div[ng-reflect-form-group], div[formArrayName="lines"] > div',
    );
    expect(rows.length).toBeGreaterThan(0);
    expect(rows[0].querySelector('sa-select')).not.toBeNull();
  });

  /** An approved order is what the supplier was told; the server refuses PATCH. */
  it('renders an approved order as a record, with its item resolved', () => {
    const fixture = renderOrderPage(
      order({ orderStatus: 'approved', approvedAt: '2026-09-02T10:00:00' }),
    );

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('RM-OCC');
  });

  /**
   * The bar is NOT clamped: an over-delivered order is normal, and a bar pinned
   * at full says the opposite of what happened. Only the CSS width is capped.
   */
  it('reports over-delivery rather than clamping it', () => {
    const over = order({
      orderStatus: 'received',
      lines: [
        {
          itemId: 'i1',
          quantity: 400000,
          unitPrice: 3.15,
          lineTotal: 1260000,
          receivedQuantity: 440000,
        },
      ],
    });
    const fixture = renderOrderPage(over);
    const page = fixture.componentInstance as unknown as {
      progressPercent: () => number;
      barWidth: () => number;
    };

    expect(page.progressPercent()).toBe(110);
    expect(page.barWidth()).toBe(100);
    expect(fixture.nativeElement.textContent).toContain('factory.purchaseOrders.overDelivered');
  });

  /**
   * The quantity box says which unit its figure is in.
   *
   * `quantity` is in the item's BASE unit, and the symbol comes off the item
   * picker's own rows — the items lookup declares `baseUomId` in `meta_fields`
   * AND populates it (`select: 'name code symbol'`), so the option list already
   * carries it. Verified against the live endpoint, which returns
   * `baseUomId: { _id, code, name, symbol: 'KG' }`.
   */
  it('labels a line quantity with the item base unit symbol', () => {
    const ROWS = [
      { _id: 'i1', label: 'OCC', baseUomId: { _id: 'u1', code: 'UOM-00001', symbol: 'KG' } },
      { _id: 'i2', label: 'Reel', baseUomId: { _id: 'u2', code: 'UOM-00004' } },
      { _id: 'i3', label: 'Bare', baseUomId: 'u1' },
    ];

    // One render for the whole case: `renderOrderPage` resets the TestBed and
    // builds the page, and doing that per assertion exhausts the heap.
    const page = renderOrderPage(order()).componentInstance as unknown as {
      baseUnitSymbol: (item: unknown) => string;
    };
    // It takes the ROW now — `<sa-select>` memoises the lookup in
    // `selectedData()`, so the screen no longer searches the option list on
    // every change-detection pass.
    const symbol = (item: unknown) => page.baseUnitSymbol(item);

    expect(symbol(ROWS[0])).toBe('KG');
    // `symbol` is optional on `ErpUnit`; the code still names the unit.
    expect(symbol(ROWS[1])).toBe('UOM-00004');
    // If the lookup ever stops populating the relation, `baseUomId` is a bare
    // ObjectId — a hex string beside a quantity is worse than a blank.
    expect(symbol(ROWS[2])).toBe('');
    // Nothing picked yet, or the option list has not arrived.
    expect(symbol(null)).toBe('');
    expect(symbol(undefined)).toBe('');
  });
});

function renderReceiptPage(row: GoodsReceiptRow) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: GoodsReceiptsApi,
        useValue: {
          get: (): Observable<GoodsReceiptRow> => of(row),
          update: () => of(row),
          post: () => of(row),
          reverse: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: PartnersApi, useValue: { suppliers: () => of(SUPPLIERS) } },
      { provide: ItemsApi, useValue: { get: () => of(ITEM) } },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(GoodsReceiptDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the goods receipt detail page renders', () => {
  /**
   * The lines are a FIELDSET each, not rows in a table.
   *
   * The grid was `min-w-[72rem]` and scrolled sideways, so nine columns of
   * inputs were read through a window and the header saying which was which was
   * off-screen by the time somebody reached the price. A receipt has two or
   * three lines; there was nothing to scan.
   *
   * Asserted on the `formArrayName` container and a real fieldset inside it,
   * because that is what carries the form binding — a test that only counted
   * elements would pass on a layout with no controls bound to anything.
   */
  it('renders a draft with the weighbridge and one fieldset per line', () => {
    const fixture = renderReceiptPage(receipt());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('GR-00007');
    expect(text).toContain('factory.goodsReceipts.weighbridgeSection');

    const lines = fixture.nativeElement.querySelector('[formArrayName="lines"]');
    expect(lines).not.toBeNull();
    expect(lines.querySelector('fieldset')).not.toBeNull();

    // Every field carries its own label, which is the point of the change.
    expect(text).toContain('factory.goodsReceipts.fields.receivedQuantity');
    expect(text).toContain('factory.goodsReceipts.fields.unitPrice');
  });

  /**
   * `received − deduction − rejected = accepted`, and every figure below is
   * derived from a MIRRORED form value — a `computed` reading `lines.controls`
   * would be evaluated once and never again.
   */
  it('derives the accepted quantity and the value from the form', () => {
    const fixture = renderReceiptPage(receipt());
    const page = fixture.componentInstance as unknown as {
      acceptedTotal: () => number;
      valueTotal: () => number;
      netWeight: () => number;
      weightMismatch: () => boolean;
    };

    // 20,000 received − 500 deducted = 19,500 accepted, at 3.15.
    expect(page.acceptedTotal()).toBe(19500);
    expect(page.valueTotal()).toBe(61425);
    // 32,000 gross − 12,000 tare = 20,000, which the lines agree with exactly.
    expect(page.netWeight()).toBe(20000);
    expect(page.weightMismatch()).toBe(false);
  });

  /**
   * The threshold is the SERVER's — a stricter one warns about saves that
   * succeed, a looser one stays silent about saves that fail.
   */
  it('warns when the lines and the scale disagree beyond the server tolerance', () => {
    const fixture = renderReceiptPage(
      receipt({ grossWeight: 32000, tareWeight: 12000, lines: [
        {
          itemId: 'i1',
          receivedQuantity: 19000,
          warehouseId: 'w1',
          unitPrice: 3.15,
          lineTotal: 59850,
          acceptedQuantity: 19000,
        },
      ] }),
    );
    const page = fixture.componentInstance as unknown as {
      weightGap: () => number;
      weightMismatch: () => boolean;
    };

    expect(page.weightGap()).toBe(-1000);
    expect(page.weightMismatch()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('factory.goodsReceipts.weightMismatch');
  });

  /** A posted receipt has moved stock: a record, not a disabled form. */
  it('renders a posted receipt as a record', () => {
    const fixture = renderReceiptPage(
      receipt({ receiptStatus: 'posted', postedAt: '2026-09-02T12:00:00' }),
    );

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('RM-OCC');
  });
});

/**
 * The rejection reason is required only while there IS a rejection.
 *
 * ## The bug
 *
 * The reason input renders behind `@if (vm.rejected)`, so clearing the rejected
 * quantity DESTROYS the element — while the control stays in the FormGroup,
 * because `lineGroup` declares it. A validator attached when the rejection
 * appeared therefore outlives the field: an invalid control nobody can see and
 * nobody can reach, and a form that will not submit with nothing on screen
 * saying why.
 *
 * `sa-control`'s `[required]` is presentational and adds no validator, so
 * before this the rule was not enforced in the browser at all — the save went
 * to the server and came back 422 `receiptRejectionReasonRequired`.
 */
describe('the rejection reason follows the rejection', () => {
  const lineAt = (page: any, index = 0) => page.lines.at(index);

  function receiptPage() {
    const fixture = renderReceiptPage(receipt());
    return fixture.componentInstance as any;
  }

  it('is not required while nothing is rejected', () => {
    const page = receiptPage();
    const reason = lineAt(page).get('rejectionReason');

    expect(reason.hasValidator(Validators.required)).toBe(false);
    expect(page.form.valid || reason.valid).toBe(true);
  });

  it('becomes required the moment something is rejected', () => {
    const page = receiptPage();
    lineAt(page).patchValue({ rejectedQuantity: 50 });

    const reason = lineAt(page).get('rejectionReason');
    expect(reason.hasValidator(Validators.required)).toBe(true);
    expect(reason.valid).toBe(false);
  });

  /**
   * THE regression: clearing the rejection must clear the requirement.
   *
   * Otherwise the field is gone from the screen and still invalid, and the only
   * way out is a reload.
   */
  it('stops being required when the rejection is removed', () => {
    const page = receiptPage();
    const reason = lineAt(page).get('rejectionReason');

    lineAt(page).patchValue({ rejectedQuantity: 50 });
    expect(reason.hasValidator(Validators.required)).toBe(true);

    lineAt(page).patchValue({ rejectedQuantity: null });

    expect(reason.hasValidator(Validators.required)).toBe(false);
    expect(reason.valid).toBe(true);
  });

  /**
   * And the stale reason goes with it.
   *
   * A reason left on a line that rejects nothing is a sentence in the record
   * about something that did not happen — and the server would store it.
   */
  it('clears the reason itself when the rejection is removed', () => {
    const page = receiptPage();

    lineAt(page).patchValue({ rejectedQuantity: 50, rejectionReason: 'wrong grade' });
    expect(lineAt(page).get('rejectionReason').value).toBe('wrong grade');

    lineAt(page).patchValue({ rejectedQuantity: 0 });

    expect(lineAt(page).get('rejectionReason').value).toBe('');
  });

  /** A reason that IS given satisfies it, so the form can be submitted. */
  it('is satisfied by a reason', () => {
    const page = receiptPage();
    lineAt(page).patchValue({ rejectedQuantity: 50, rejectionReason: 'contaminated' });

    expect(lineAt(page).get('rejectionReason').valid).toBe(true);
  });
});
