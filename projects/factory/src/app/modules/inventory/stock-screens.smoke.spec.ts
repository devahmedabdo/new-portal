import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ItemsApi, UnitsApi, WarehousesApi } from './data-access/inventory.api';
import { ItemRow } from './data-access/inventory.models';
import { StockLotsApi, StockMovementsApi, StockReportsApi } from './data-access/stock.api';
import { StockLotRow, StockMovementRow } from './data-access/stock.models';
import { ItemDetailsPage } from './items/item-details-page';
import { ItemFormModal } from './items/item-form-modal';
import { LotDetailsPage } from './stock-lots/lot-details-page';
import { StockLotFormModal } from './stock-lots/stock-lot-form-modal';
import { MovementDetailsPage } from './stock-movements/movement-details-page';
import { StockMovementFormModal } from './stock-movements/stock-movement-form-modal';
import { StockOnHandPage } from './stock-reports/stock-on-hand-page';

/**
 * Do the stock screens actually render?
 *
 * ## Why this exists
 *
 * This phase moved a lot and a movement out of their modals and onto pages of
 * their own, and the pieces it is built from are exactly the ones that fail at
 * RENDER time and pass every other check:
 *
 *  - `provideFormStore` reading `ActivatedRoute.paramMap` — a screen declaring the
 *    id as an `input.required` instead compiles, renders nothing, and throws
 *    NG0950 with no request and no banner;
 *  - `sa-column` cells, which only receive their row because the table passes it
 *    as template context;
 *  - content projected on `[title-end]` / `[panel-footer]` / `modalFooter`, where
 *    a wrong selector renders in the wrong place and errors nowhere;
 *  - `formControlName` inside a `formArrayName`, which throws while rendering.
 *
 * None of that fails `ng build`, and a unit test over pure helpers never
 * instantiates a component. The whole phase is covered rather than one
 * representative, because a mistake made while writing five similar templates is
 * usually made in all five.
 *
 * These are deliberately shallow — they assert the screen stood up and shows the
 * record, not what every field contains. The stock rules live in `stock.spec.ts`.
 */

/**
 * Every stock grant.
 *
 * The action buttons are behind `*appHasPerm`, so a spec with no permissions
 * renders the pages with their headers empty — and would pass while asserting
 * nothing about the lifecycle rules that decide which action appears. Granting
 * everything is what makes "offered only while undecided" a statement about the
 * lifecycle rather than about the permission.
 */
const GRANTS: Record<string, boolean> = {
  'erp_items:view': true,
  'erp_items:create': true,
  'erp_items:update': true,
  'erp_items:delete': true,
  'erp_stock_lots:view': true,
  'erp_stock_lots:create': true,
  'erp_stock_lots:update': true,
  'erp_stock_lots:delete': true,
  'erp_stock_movements:view': true,
  'erp_stock_movements:create': true,
  'erp_stock_movements:update': true,
  'erp_stock_movements:delete': true,
  'erp_stock_movements:post': true,
};

/** Keys render as themselves; this spec is about the screens, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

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

/** Everything CDK Dialog gives a modal, stubbed. */
const DIALOG = (value: unknown) => [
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

// ── fixtures ────────────────────────────────────────────────────────────────

function lot(extra: Record<string, unknown> = {}): StockLotRow {
  return {
    _id: 'lot1',
    code: 'JR-2026-00125',
    itemId: 'i1',
    item: { _id: 'i1', code: 'FG-BROWN-500', name: { ar: 'كرافت', en: 'Kraft' } },
    lotType: 'reel',
    initialQuantity: 2850,
    remainingQuantity: 1900,
    stockValue: 19000,
    isConsumed: false,
    measured: { grade: 'Brown', gsm: 500, width: 3000, moisture: 7.5 },
    warehouseId: 'w1',
    warehouse: { _id: 'w1', code: 'WH-FG', name: { ar: 'المخزن', en: 'Main' } },
    location: 'Bay 4',
    qcStatus: 'pending',
    parentLotIds: ['lot0'],
    producedAt: '2026-09-01T08:40:00',
    status: 'active',
    ...extra,
  } as StockLotRow;
}

const ITEM = {
  _id: 'i1',
  code: 'FG-BROWN-500',
  name: { ar: 'كرافت', en: 'Kraft' },
  tracking: 'reel',
  baseUom: { _id: 'u1', code: 'KG', name: { ar: 'كجم', en: 'kg' }, symbol: 'kg' },
  // The other half of the comparison the lot page exists to show.
  paperSpec: { grade: 'Brown', gsm: 490, width: 3000, moisture: 8 },
};

const WAREHOUSE = { _id: 'w1', code: 'WH-FG', name: { ar: 'المخزن', en: 'Main' } };

function movement(extra: Record<string, unknown> = {}): StockMovementRow {
  return {
    _id: 'm1',
    code: 'SM-00042',
    date: '2026-09-01T00:00:00',
    movementType: 'receipt',
    movementStatus: 'draft',
    source: 'manual',
    description: 'Truck 4412',
    reference: 'DN-88231',
    lines: [
      {
        itemId: 'i1',
        lotId: 'lot1',
        warehouseId: 'w1',
        direction: 'in',
        quantity: 10250,
        unitCost: 3.15,
        lineValue: 32287.5,
      },
    ],
    totalValue: 32287.5,
    status: 'active',
    ...extra,
  } as StockMovementRow;
}

// ── the create modals ───────────────────────────────────────────────────────

const MODALS: [string, Type<unknown>][] = [
  ['item', ItemFormModal],
  ['lot', StockLotFormModal],
  ['stock movement', StockMovementFormModal],
];

describe('the stock create modals open', () => {
  it.each(MODALS)('renders the %s form', (_name, modal) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...BASE(),
        ...DIALOG('new'),
        { provide: StockMovementsApi, useValue: { enums: () => of({ types: ['receipt', 'transfer'], statuses: [], directions: [], sources: [] }) } },
        { provide: StockLotsApi, useValue: { enums: () => of({ types: [], qcStatuses: [] }) } },
        { provide: ItemsApi, useValue: { enums: () => of({ types: ['finished_good'], tracking: ['none', 'reel'] }) } },
        { provide: UnitsApi, useValue: { lookup: () => of([{ _id: 'u1', label: 'kg', dimension: 'mass' }]) } },
      ] as any[],
    });

    const fixture = TestBed.createComponent(modal);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
  });

  /**
   * The save bar projects on `[modalFooter]`, camelCase.
   *
   * `modal-footer` is a plain attribute nothing selects, so the bar renders in
   * the modal BODY under the form and nothing errors. It shipped that way on two
   * stock modals once already.
   */
  it.each(MODALS)('puts the %s save bar in the modal footer', (_name, modal) => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...BASE(),
        ...DIALOG('new'),
        { provide: StockMovementsApi, useValue: { enums: () => of({ types: [], statuses: [], directions: [], sources: [] }) } },
        { provide: StockLotsApi, useValue: { enums: () => of({ types: [], qcStatuses: [] }) } },
        { provide: ItemsApi, useValue: { enums: () => of({ types: ['finished_good'], tracking: ['none', 'reel'] }) } },
        { provide: UnitsApi, useValue: { lookup: () => of([{ _id: 'u1', label: 'kg', dimension: 'mass' }]) } },
      ] as any[],
    });

    const fixture = TestBed.createComponent(modal);
    fixture.detectChanges();

    expect(fixture.nativeElement.querySelector('sa-modal-shell [modalFooter]')).not.toBeNull();
  });
});

// ── the detail pages ────────────────────────────────────────────────────────

function renderLotPage(row: StockLotRow, item: unknown = ITEM) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: StockLotsApi,
        useValue: {
          get: (): Observable<StockLotRow> => of(row),
          enums: () => of({ types: ['reel'], qcStatuses: ['pending', 'approved'] }),
          update: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: ItemsApi, useValue: { get: () => of(item) } },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(LotDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the lot detail page renders', () => {
  it('shows the lot, its balances and its edit form', () => {
    const fixture = renderLotPage(lot());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('JR-2026-00125');
    expect(text).toContain('FG-BROWN-500');
    // Remaining AND initial — `initialQuantity` alone would read as stock.
    expect(text).toContain('1,900');
    expect(text).toContain('2,850');
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
  });

  /**
   * The actuals beside the specification: the comparison a lot detail screen
   * exists for. `sa-column` cells only receive their row as template context, so
   * an empty context renders a table of blanks and errors nowhere.
   */
  it('renders the measured value against the specified one', () => {
    const fixture = renderLotPage(lot());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('500'); // measured gsm
    expect(text).toContain('490'); // specified gsm
    expect(text).toContain('+10'); // the signed difference
  });

  /** A lot of starch has no measurements at all — the branch nobody looks at. */
  it('renders a lot with nothing measured', () => {
    const fixture = renderLotPage(lot({ measured: null, parentLotIds: [] }), {
      ...ITEM,
      paperSpec: null,
    });
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('factory.stockLots.noMeasurements');
    expect(text).toContain('factory.lotTrace.noParents');
  });

  /** The quality worklist's whole point: an undecided lot offers the decision. */
  it('offers the quality decision only while the lot is undecided', () => {
    const pending = renderLotPage(lot({ qcStatus: 'pending' }));
    expect(pending.nativeElement.textContent).toContain('factory.lotQcStatus.approved');

    const decided = renderLotPage(lot({ qcStatus: 'approved' }));
    const buttons = Array.from(
      decided.nativeElement.querySelectorAll('sa-card sa-btn'),
      (b: any) => b.textContent.trim(),
    );
    expect(buttons.join(' ')).not.toContain('factory.lotQcStatus.rejected');
  });
});

function renderMovementPage(row: StockMovementRow) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: StockMovementsApi,
        useValue: {
          get: (): Observable<StockMovementRow> => of(row),
          enums: () =>
            of({
              types: ['receipt', 'transfer'],
              statuses: ['draft', 'posted', 'reversed'],
              directions: ['in', 'out'],
              sources: ['manual'],
            }),
          update: () => of(row),
          post: () => of(row),
          reverse: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: ItemsApi, useValue: { get: () => of(ITEM) } },
      { provide: WarehousesApi, useValue: { get: () => of(WAREHOUSE) } },
      {
        provide: StockLotsApi,
        useValue: { get: () => of(lot()), available: () => of([lot()]) },
      },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(MovementDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the movement detail page renders', () => {
  /** A draft is editable in full, line grid included. */
  it('renders a draft as a form with its lines', () => {
    const fixture = renderMovementPage(movement());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('SM-00042');
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    // `formArrayName` + `formControlName` inside it throws at render when wrong.
    expect(fixture.nativeElement.querySelector('tbody[formArrayName="lines"] tr')).not.toBeNull();
  });

  /**
   * A posted movement is a RECORD, not a disabled form: no controls at all, and
   * the line ids resolved to names rather than left as ObjectIds.
   */
  it('renders a posted movement as a record, with named lines', () => {
    const fixture = renderMovementPage(
      movement({ movementStatus: 'posted', postedAt: '2026-09-01T10:12:00' }),
    );
    const text = fixture.nativeElement.textContent as string;

    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(text).toContain('FG-BROWN-500'); // the item, resolved
    expect(text).toContain('WH-FG'); // the warehouse, resolved
    expect(text).toContain('JR-2026-00125'); // the lot, resolved
  });

  /**
   * Both rows count, so the page links them. A screen that hid either would
   * render a reversal alone and appear to report negative stock.
   */
  it('links a reversed movement to its reversal', () => {
    const fixture = renderMovementPage(
      movement({ movementStatus: 'reversed', reversedBy: 'm2' }),
    );
    expect(fixture.nativeElement.textContent).toContain(
      'factory.stockMovements.openReversal',
    );
  });
});

// ── the report ──────────────────────────────────────────────────────────────

describe('the stock on hand report renders', () => {
  const ROWS = {
    rows: [
      {
        itemId: 'i1',
        code: 'FG-BROWN-500',
        name: { ar: 'كرافت', en: 'Kraft' },
        type: 'finished_goods',
        tracking: 'reel',
        quantity: 124000,
        value: 496000,
        averageCost: 4,
        reorderLevel: 200000,
        belowReorder: true,
      },
    ],
    totalValue: 496000,
  };

  function render(result: unknown) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...BASE(),
        { provide: StockReportsApi, useValue: { onHand: () => of(result) } },
        { provide: ItemsApi, useValue: { enums: () => of({ types: ['finished_goods'] }) } },
      ] as any[],
    });

    const fixture = TestBed.createComponent(StockOnHandPage);
    fixture.detectChanges();
    return fixture;
  }

  it('shows the rows, the headline figures and the reorder flag', () => {
    const fixture = render(ROWS);
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('FG-BROWN-500');
    expect(text).toContain('124,000');
    expect(text).toContain('496,000.00');
    expect(text).toContain('factory.stockOnHand.reorder');
  });

  /**
   * The filter fields are projected into `app-filter-panel`, and the switches
   * into its `[panel-footer]` slot. A wrong projection selector puts them
   * somewhere else on the page and errors nowhere at all.
   */
  it('puts the switches in the panel footer', () => {
    const fixture = render(ROWS);
    const footer = fixture.nativeElement.querySelector('app-filter-panel [panel-footer]');

    expect(footer).not.toBeNull();
    expect(footer.querySelectorAll('sa-selection').length).toBe(3);
  });

  it('renders the empty result without losing its controls', () => {
    const fixture = render({ rows: [], totalValue: 0 });
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('factory.stockOnHand.empty');
    expect(fixture.nativeElement.querySelector('app-filter-panel')).not.toBeNull();
  });
});

// ── the item detail page ────────────────────────────────────────────────────

const ITEM_ROW = {
  _id: 'i1',
  code: 'FG-BROWN-500',
  name: { ar: 'كرافت', en: 'Kraft' },
  categoryId: 'c1',
  category: { _id: 'c1', code: 'FG', name: { ar: 'تام', en: 'Finished' } },
  type: 'finished_good',
  baseUomId: 'u1',
  baseUom: { _id: 'u1', code: 'KG', name: { ar: 'كجم', en: 'kg' }, symbol: 'kg' },
  purchaseUomId: null,
  salesUomId: null,
  tracking: 'reel',
  paperSpec: { grade: 'Brown', gsm: 490, width: 3000 },
  reorderLevel: 200000,
  minStock: 1000,
  maxStock: 500000,
  standardCost: 4,
  barcode: '',
  notes: '',
  isActive: true,
  status: 'active',
} as unknown as ItemRow;

const UNITS = [
  { _id: 'u1', label: 'kg', dimension: 'mass' },
  { _id: 'u2', label: 'ton', dimension: 'mass' },
  // Another dimension entirely: the pickers must never offer it.
  { _id: 'u3', label: 'metre', dimension: 'length' },
];

function renderItemPage(row: ItemRow, grants: Record<string, boolean> = GRANTS) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: ItemsApi,
        useValue: {
          get: (): Observable<ItemRow> => of(row),
          enums: () =>
            of({
              types: ['finished_good', 'raw_material'],
              tracking: ['none', 'batch', 'reel'],
            }),
          update: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: UnitsApi, useValue: { lookup: () => of(UNITS) } },
      {
        provide: StockReportsApi,
        useValue: {
          valuation: () => of({ itemId: row._id, quantity: 124000, value: 496000, averageCost: 4 }),
        },
      },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(grants);
  const fixture = TestBed.createComponent(ItemDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the item detail page renders', () => {
  it('shows the item and every section of its form', () => {
    const fixture = renderItemPage(ITEM_ROW);
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('FG-BROWN-500');
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    // The four subjects, each in its own card.
    expect(text).toContain('factory.items.basicsSection');
    expect(text).toContain('factory.items.unitsSection');
    expect(text).toContain('factory.items.stockSection');
    expect(text).toContain('factory.items.paperSection');
  });

  /**
   * THE unit rule: a purchase or sales unit must share the base's dimension, or
   * there is no conversion factor to it. The pickers offer only units that do,
   * which turns a 422 into an input that cannot be made.
   */
  it('offers only units sharing the base dimension to the dependent pickers', () => {
    const fixture = renderItemPage(ITEM_ROW);
    const page = fixture.componentInstance as unknown as {
      convertibleUnits: () => { _id: string }[];
    };

    expect(page.convertibleUnits().map((u) => u._id)).toEqual(['u1', 'u2']);
  });

  /**
   * The stock figures come from the ledger and sit behind a DIFFERENT grant: a
   * catalogue clerk may maintain the record without being allowed to see money.
   */
  it('shows the stock figures only with the stock grant', () => {
    const withStock = renderItemPage(ITEM_ROW);
    expect(withStock.nativeElement.querySelectorAll('sa-kpi').length).toBe(3);

    const withoutStock = renderItemPage(ITEM_ROW, { 'erp_items:view': true });
    expect(withoutStock.nativeElement.querySelectorAll('sa-kpi').length).toBe(0);
  });

  /**
   * The server's own rule, mirrored: `minStock` above `maxStock` is a 422 on
   * `minStock`. Saying so here means nobody has to send the save to find out.
   */
  it('flags a minimum above the maximum before the save goes out', () => {
    const fixture = renderItemPage(ITEM_ROW);
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(form.get('minStock').hasError('minAboveMax')).toBe(false);

    form.get('minStock').setValue(900000);
    fixture.detectChanges();

    expect(form.get('minStock').hasError('minAboveMax')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('factory.items.minAboveMax');
  });

  /**
   * A spec that exists must stay visible when the block is collapsed, or the
   * screen appears to have lost readings somebody took.
   */
  it('opens the paper block for an item that already carries a spec', () => {
    const fixture = renderItemPage(ITEM_ROW);
    expect(fixture.nativeElement.textContent).toContain('factory.items.paper.gsm');
  });
});
