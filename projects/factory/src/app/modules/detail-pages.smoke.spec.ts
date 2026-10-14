import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { QualityInspectionsApi } from './quality/data-access/quality.api';
import { QualityInspectionDetailsPage } from './quality/quality-inspections/quality-inspection-details-page';
import { CuttingOrdersApi } from './slitting/data-access/slitting.api';
import { CuttingOrderDetailsPage } from './slitting/cutting-orders/cutting-order-details-page';
import { StockLotsApi } from './inventory/data-access/stock.api';
import {
  DeliveryNotesApi,
  SalesOrdersApi,
  SalesReturnsApi,
} from './sales/data-access/sales.api';
import { DeliveryNoteDetailsPage } from './sales/delivery-notes/delivery-note-details-page';
import { SalesOrderDetailsPage } from './sales/sales-orders/sales-order-details-page';
import { SalesReturnDetailsPage } from './sales/sales-returns/sales-return-details-page';

/**
 * Do the five detail pages this phase created actually render?
 *
 * ## Why this exists
 *
 * Every one of them was built the same way, and every piece of that way fails at
 * RENDER time while passing the build:
 *
 *  - `provideFormStore` whose `load` reads `ActivatedRoute.paramMap` — a page
 *    that read a snapshot, or declared the id as `input.required`, renders
 *    nothing and throws NG0950 with no request and no banner;
 *  - a `formArrayName` grid, which throws while rendering when its container is
 *    wrong;
 *  - `sa-card` content and `[title-end]` projection, where a wrong selector
 *    renders in the wrong place and errors NOWHERE;
 *  - a read-only branch that must show a record rather than a disabled form.
 *
 * `ng build` sees none of it, and a unit test over pure helpers never
 * instantiates a component. All five are covered rather than one representative,
 * because a mistake made while transforming five near-identical files is usually
 * made in all five.
 *
 * The arithmetic each page carries is asserted in its own module's spec — the
 * weighbridge in `sales.smoke.spec.ts`, the cutting fit in
 * `slitting.smoke.spec.ts`. This file is about the pages standing up.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * Every grant these pages gate an action on.
 *
 * Without them the header cards render empty, and a test asserting "a draft
 * offers Post" would be asserting nothing about the LIFECYCLE — only about the
 * permission.
 */
const GRANTS: Record<string, boolean> = {
  'erp_quality_inspections:view': true,
  'erp_quality_inspections:update': true,
  'erp_quality_inspections:delete': true,
  'erp_quality_inspections:approve': true,
  'erp_cutting_orders:view': true,
  'erp_cutting_orders:update': true,
  'erp_cutting_orders:delete': true,
  'erp_cutting_orders:post': true,
  'erp_sales_orders:view': true,
  'erp_sales_orders:update': true,
  'erp_sales_orders:delete': true,
  'erp_sales_orders:approve': true,
  'erp_delivery_notes:view': true,
  'erp_delivery_notes:update': true,
  'erp_delivery_notes:delete': true,
  'erp_delivery_notes:post': true,
  'erp_sales_returns:view': true,
  'erp_sales_returns:update': true,
  'erp_sales_returns:delete': true,
  'erp_sales_returns:post': true,
};

function render(
  page: Type<unknown>,
  row: Record<string, unknown>,
  apis: { provide: unknown; useValue: unknown }[],
) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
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
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: String(row['_id']) })) },
      },
      ...apis,
    ] as never[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

/**
 * The CRUD surface every one of these pages calls on its own record, plus the
 * few reads they make on top of it.
 *
 * Stubbed as one object rather than per page: a page that starts calling a new
 * endpoint should fail LOUDLY here, not silently render half a screen.
 */
const docApi = (row: { _id?: unknown } | unknown) => ({
  /*
   * ANSWERS ONLY FOR THE RIGHT ID.
   *
   * A stub that returned the row whatever it was asked for would make every
   * assertion below blind to the bug they exist to catch: a page reading a
   * route SNAPSHOT, or the wrong param, would still be handed the record and
   * still render it. Proved by reintroducing exactly that and watching nothing
   * fail — so the id is checked here instead.
   */
  get: (id: unknown): Observable<unknown> =>
    String(id) === String((row as { _id?: unknown })._id)
      ? of(row)
      : throwError(() => new Error('asked for ' + String(id))),
  update: () => of(row),
  post: () => of(row),
  reverse: () => of(row),
  approve: () => of(row),
  cancel: () => of(row),
  recalculate: () => of(row),
  complete: () => of(row),
  remove: () => of(null),
  // What the order still owes, and what could serve it.
  requirement: () => of({ lines: [] }),
  candidates: () => of({ lots: [] }),
  // What has already come back off a despatch.
  forDeliveryNote: () => of([]),
  enums: () => of({ statuses: [], decisions: [], dispositions: ['restock'] }),
});

// ── fixtures ────────────────────────────────────────────────────────────────

const INSPECTION = (extra: Record<string, unknown> = {}) => ({
  _id: 'qi1',
  code: 'QI-00001',
  lotId: 'lot1',
  lot: { _id: 'lot1', code: 'JR-2026-00125' },
  inspectionStatus: 'draft',
  inspectedAt: '2026-09-02T00:00:00',
  lines: [
    {
      qualityParameterId: 'qp1',
      value: 142,
      toleranceMode: 'symmetric',
      target: 140,
      tolerance: 5,
      unit: 'gsm',
      wasRequired: true,
      result: 'pass',
    },
  ],
  status: 'active',
  ...extra,
});

const CUT = (extra: Record<string, unknown> = {}) => ({
  _id: 'co1',
  code: 'CO-00001',
  parentLotId: 'lot1',
  parentLot: { _id: 'lot1', code: 'JR-1' },
  cuttingStatus: 'draft',
  cuttingDate: '2026-09-02T00:00:00',
  lines: [{ itemId: 'i1', width: 550, count: 4 }],
  status: 'active',
  ...extra,
});

const SALES_ORDER = (extra: Record<string, unknown> = {}) => ({
  _id: 'so1',
  code: 'SO-00001',
  partnerId: 'p1',
  partner: { _id: 'p1', code: 'CUS-1', name: 'Carton Co' },
  orderDate: '2026-09-02T00:00:00',
  orderStatus: 'draft',
  lines: [{ itemId: 'i1', quantity: 20000, unitPrice: 5, lineTotal: 100000, deliveredQuantity: 0 }],
  totalAmount: 100000,
  status: 'active',
  ...extra,
});

const NOTE = (extra: Record<string, unknown> = {}) => ({
  _id: 'dn1',
  code: 'DN-00001',
  partnerId: 'p1',
  partner: { _id: 'p1', code: 'CUS-1', name: 'Carton Co' },
  deliveryDate: '2026-09-02T00:00:00',
  deliveryStatus: 'draft',
  lines: [{ itemId: 'i1', quantity: 12000, lineTotal: 60000 }],
  totalAmount: 60000,
  netWeight: 0,
  status: 'active',
  ...extra,
});

const RETURN = (extra: Record<string, unknown> = {}) => ({
  _id: 'sr1',
  code: 'SR-00001',
  partnerId: 'p1',
  partner: { _id: 'p1', code: 'CUS-1', name: 'Carton Co' },
  returnDate: '2026-09-02T00:00:00',
  returnStatus: 'draft',
  reason: 'Wet on arrival',
  disposition: 'restock',
  lines: [{ itemId: 'i1', quantity: 2000, lineTotal: 10000 }],
  totalAmount: 10000,
  status: 'active',
  ...extra,
});

// ── the five pages stand up ─────────────────────────────────────────────────

describe('every detail page renders its record', () => {
  const CASES: [string, Type<unknown>, Record<string, unknown>, { provide: unknown; useValue: unknown }[], string][] = [
    [
      'quality inspection',
      QualityInspectionDetailsPage,
      INSPECTION(),
      [{ provide: QualityInspectionsApi, useValue: { ...docApi(INSPECTION()), enums: () => of({ statuses: [], decisions: ['approved', 'rejected'] }) } }],
      'QI-00001',
    ],
    [
      'cutting order',
      CuttingOrderDetailsPage,
      CUT(),
      [
        { provide: CuttingOrdersApi, useValue: docApi(CUT()) },
        { provide: StockLotsApi, useValue: { get: () => of({ _id: 'lot1', code: 'JR-1', initialQuantity: 4000 }) } },
      ],
      'CO-00001',
    ],
    [
      'sales order',
      SalesOrderDetailsPage,
      SALES_ORDER(),
      [{ provide: SalesOrdersApi, useValue: docApi(SALES_ORDER()) }],
      'SO-00001',
    ],
    [
      'delivery note',
      DeliveryNoteDetailsPage,
      NOTE(),
      [{ provide: DeliveryNotesApi, useValue: docApi(NOTE()) }],
      'DN-00001',
    ],
    [
      'sales return',
      SalesReturnDetailsPage,
      RETURN(),
      [
        { provide: SalesReturnsApi, useValue: docApi(RETURN()) },
        { provide: DeliveryNotesApi, useValue: docApi(NOTE()) },
      ],
      'SR-00001',
    ],
  ];

  it.each(CASES)('renders the %s', (_name, page, row, apis, code) => {
    const fixture = render(page, row, apis);

    // The record reached the screen — which is what `paramMap` + the holder
    // effect exist to do, and what a snapshot read would break silently.
    expect(fixture.nativeElement.textContent).toContain(code);
    // A draft is editable, so there is a form.
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
  });

  /**
   * Every page is built from `sa-card`. A page that rendered its sections as
   * bare divs would look almost right and lose every header — so the count is
   * asserted rather than the look.
   */
  it.each(CASES)('builds the %s page from cards', (_name, page, row, apis) => {
    const fixture = render(page, row, apis);
    expect(fixture.nativeElement.querySelectorAll('sa-card').length).toBeGreaterThan(1);
  });
});

// ── the lifecycle each page gates on ────────────────────────────────────────

describe('a posted document is a record, not a disabled form', () => {
  it('renders a posted cutting order without a save bar', () => {
    const posted = CUT({ cuttingStatus: 'posted', postedAt: '2026-09-02T10:00:00' });
    const fixture = render(CuttingOrderDetailsPage, posted, [
      { provide: CuttingOrdersApi, useValue: docApi(posted) },
      { provide: StockLotsApi, useValue: { get: () => of({ _id: 'lot1', code: 'JR-1' }) } },
    ]);

    expect((fixture.componentInstance as { readOnly: () => boolean }).readOnly()).toBe(true);
    expect(fixture.nativeElement.querySelector('app-form-save-bar')).toBeNull();
  });

  it('renders a posted delivery note without a save bar', () => {
    const posted = NOTE({ deliveryStatus: 'posted', postedAt: '2026-09-02T10:00:00' });
    const fixture = render(DeliveryNoteDetailsPage, posted, [
      { provide: DeliveryNotesApi, useValue: docApi(posted) },
    ]);

    expect((fixture.componentInstance as { readOnly: () => boolean }).readOnly()).toBe(true);
    expect(fixture.nativeElement.querySelector('app-form-save-bar')).toBeNull();
  });

  /**
   * Post is a SEPARATE grant from create — keying a despatch and committing it
   * to the ledger are two people — and the guard is the lifecycle, not the
   * permission. A posted note offers Reverse and never Post.
   */
  it('offers Post on a draft and Reverse on a posted one', () => {
    const draft = render(DeliveryNoteDetailsPage, NOTE(), [
      { provide: DeliveryNotesApi, useValue: docApi(NOTE()) },
    ]).componentInstance as { canPost: () => boolean; canReverse: () => boolean };
    expect(draft.canPost()).toBe(true);
    expect(draft.canReverse()).toBe(false);

    const posted = NOTE({ deliveryStatus: 'posted' });
    const after = render(DeliveryNoteDetailsPage, posted, [
      { provide: DeliveryNotesApi, useValue: docApi(posted) },
    ]).componentInstance as { canPost: () => boolean; canReverse: () => boolean };
    expect(after.canPost()).toBe(false);
    expect(after.canReverse()).toBe(true);
  });
});

// ── the inspection's own rule ───────────────────────────────────────────────

describe('the inspection sheet asks for a reason only against the readings', () => {
  function sheet(row: Record<string, unknown>) {
    return render(QualityInspectionDetailsPage, row, [
      {
        provide: QualityInspectionsApi,
        useValue: { ...docApi(row), enums: () => of({ statuses: [], decisions: ['approved', 'rejected'] }) },
      },
    ]).componentInstance as {
      setDecision: (value: string) => void;
      needsReason: () => boolean;
      reasonMissing: () => boolean;
      overall: () => string;
    };
  }

  /** Every reading inside its bounds, approved — nothing to justify. */
  it('asks for nothing when the decision agrees with the readings', () => {
    const page = sheet(INSPECTION());
    expect(page.overall()).toBe('pass');

    page.setDecision('approved');
    expect(page.needsReason()).toBe(false);
  });

  /**
   * Releasing a FAILING reel is the act somebody is later asked to justify, and
   * the server requires the reason. The page asks before the button works,
   * rather than letting the sign-off bounce.
   */
  it('demands a reason when approving a failed sheet', () => {
    const failed = INSPECTION({
      lines: [
        {
          qualityParameterId: 'qp1',
          value: 200,
          toleranceMode: 'symmetric',
          target: 140,
          tolerance: 5,
          wasRequired: true,
          result: 'fail',
        },
      ],
    });
    const page = sheet(failed);
    expect(page.overall()).toBe('fail');

    page.setDecision('approved');
    expect(page.needsReason()).toBe(true);
    expect(page.reasonMissing()).toBe(true);
  });
});
