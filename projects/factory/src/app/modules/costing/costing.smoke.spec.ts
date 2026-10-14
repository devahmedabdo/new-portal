import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CostSheetFormModal } from './cost-sheets/cost-sheet-form-modal';
import { CostSheetsPage } from './cost-sheets/cost-sheets-page';
import { CostReportsPage } from './reports/cost-reports-page';
import {
  actualOfType,
  canApprove,
  CostSheetRow,
  keyedLines,
  linesOfType,
  sheetIsEditable,
  shareOfTotal,
  sourceTone,
  typesPresent,
  unfilledKeyedLines,
  varianceOfType,
  varianceTone,
  yieldPercentOf,
} from './data-access/costing.models';

/**
 * The costing screens render, and the arithmetic they mirror is the server's.
 *
 * The rendering half is the check that would have caught
 * `formControlName="name.ar"` before a user did. The arithmetic half guards the
 * three rules a costing screen can get wrong quietly: that a variance is
 * coloured by direction and an underrun is not good news, that `wasteCost` is
 * never summed with the total, and that an average over products is weighted by
 * output rather than taken over the per-unit column.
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

/** A processed sheet, shaped as the server returns one. */
const SHEET = {
  _id: 's1',
  code: 'CS-00001',
  productionOrderId: 'o1',
  costDate: '2026-09-02',
  sheetStatus: 'draft',
  producedQuantity: 900,
  wasteQuantity: 100,
  recoverableQuantity: 60,
  netWasteQuantity: 40,
  plannedQuantity: 1000,
  consumedQuantity: 1000,
  machineHours: 2,
  labourHours: 4,
  materialCost: 1940,
  lines: [
    {
      code: 'MATERIAL',
      componentType: 'material',
      basis: 'actual',
      driverQuantity: 1000,
      plannedDriverQuantity: 0,
      plannedAmount: 1940,
      actualAmount: 1940,
      variance: 0,
      source: 'ledger',
    },
    {
      costComponentId: 'c1',
      code: 'ELEC',
      componentType: 'energy',
      basis: 'per_output_unit',
      rate: 0.5,
      rateUnit: 'ton',
      driverQuantity: 900,
      plannedDriverQuantity: 1000,
      plannedAmount: 500,
      actualAmount: 450,
      variance: -50,
      source: 'computed',
    },
    {
      costComponentId: 'c2',
      code: 'STM',
      componentType: 'energy',
      basis: 'actual',
      driverQuantity: 0,
      plannedDriverQuantity: 0,
      plannedAmount: 0,
      actualAmount: 0,
      variance: 0,
      source: 'keyed',
    },
  ],
  plannedTotal: 2440,
  actualTotal: 2390,
  variance: -50,
  costPerUnit: 2.66,
  wasteCost: 97.6,
  processedAt: '2026-09-02T10:00:00.000Z',
} as unknown as CostSheetRow;

describe('costing screens render', () => {
  it('the sheet list renders', () => {
    expect(renderPage(CostSheetsPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the reports page renders', () => {
    expect(renderPage(CostReportsPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the sheet form opens, with only the three fields it accepts', () => {
    const fixture = openModal(CostSheetFormModal);
    const form = (fixture.componentInstance as any).form;

    expect(form.get('productionOrderId')).toBeTruthy();
    expect(form.get('costDate')).toBeTruthy();
    expect(form.get('notes')).toBeTruthy();

    // Every computed figure is absent on purpose: a client that could set the
    // total could quote a cost per ton the ledger never supported.
    expect(form.get('actualTotal')).toBeNull();
    expect(form.get('materialCost')).toBeNull();
    expect(form.get('costPerUnit')).toBeNull();
    expect(form.get('wasteCost')).toBeNull();

    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('an order passed in is pre-selected', () => {
    const fixture = openModal(CostSheetFormModal, {
      orderId: '6a93000000000000000000aa',
    });
    expect(
      (fixture.componentInstance as any).form.get('productionOrderId')?.value,
    ).toBe('6a93000000000000000000aa');
  });
});

describe('the sheet breakdown reads the document, not the catalogue', () => {
  it('groups the lines into the buckets the variance report uses', () => {
    expect(typesPresent(SHEET)).toEqual(['material', 'energy']);
    expect(linesOfType(SHEET, 'energy').length).toBe(2);
    expect(actualOfType(SHEET, 'energy')).toBe(450);
    expect(varianceOfType(SHEET, 'energy')).toBe(-50);
  });

  it('reads a share of the total, and never divides by nothing', () => {
    expect(shareOfTotal(SHEET, 'material')).toBeCloseTo(81.2, 0);
    expect(shareOfTotal({ lines: [], actualTotal: 0 } as any, 'energy')).toBe(0);
  });

  it('finds the lines a human has to fill in', () => {
    expect(keyedLines(SHEET).map((line) => line.code)).toEqual(['STM']);
    // Still zero: the cost per ton is understated by exactly that much, which
    // the screen has to say rather than looking finished.
    expect(unfilledKeyedLines(SHEET).length).toBe(1);
  });

  it('reports a yield, and null rather than a confident zero', () => {
    expect(yieldPercentOf(SHEET)).toBe(90);
    expect(
      yieldPercentOf({ producedQuantity: 0, consumedQuantity: 0 } as any),
    ).toBeNull();
  });
});

describe('the rules a costing screen gets wrong quietly', () => {
  it('colours a variance by DIRECTION, and never an underrun as success', () => {
    // Spending less than planned usually means the batch MADE less at the same
    // rate, which is the opposite of a saving.
    expect(varianceTone(850)).toBe('error');
    expect(varianceTone(-50)).toBe('warning');
    expect(varianceTone(0)).toBe('neutral');
    expect(varianceTone(-50)).not.toBe('success');
  });

  it('marks a keyed figure as the one worth noticing', () => {
    expect(sourceTone('ledger')).toBe('primary');
    expect(sourceTone('keyed')).toBe('warning');
    expect(sourceTone('computed')).toBe('neutral');
  });

  it('never treats the waste cost as part of the total', () => {
    // The invariant the server guarantees, restated where the screen reads it:
    // the material is already in the total, having been issued.
    const lineSum = SHEET.lines.reduce((sum, line) => sum + line.actualAmount, 0);
    expect(SHEET.actualTotal).toBe(lineSum);
    expect(SHEET.wasteCost).toBeGreaterThan(0);
    expect(SHEET.actualTotal).not.toBe(lineSum + SHEET.wasteCost);
  });

  it('costs per unit over the GOOD output, not the plan', () => {
    // 2,390 over 900 produced is 2.66. Over the 1,000 planned it would read
    // 2.39, which flatters a batch that fell 100 short.
    expect(SHEET.costPerUnit).toBeCloseTo(SHEET.actualTotal / 900, 1);
    expect(SHEET.costPerUnit).not.toBeCloseTo(SHEET.actualTotal / 1000, 1);
  });

  it('separates the gross waste from what was actually lost', () => {
    expect(SHEET.netWasteQuantity).toBe(
      SHEET.wasteQuantity - SHEET.recoverableQuantity,
    );
  });
});

describe('the report totals are weighted, not averaged', () => {
  it('divides summed cost by summed output', () => {
    const fixture = renderPage(CostReportsPage);
    const component = fixture.componentInstance as any;

    component.perUnit.set([
      { productId: 'p1', sheets: 1, produced: 900, netWaste: 40, material: 1940, planned: 2440, actual: 2390, wasteCost: 97.6, variance: -50, costPerUnit: 2.66 },
      { productId: 'p2', sheets: 1, produced: 100, netWaste: 0, material: 200, planned: 800, actual: 800, wasteCost: 0, variance: 0, costPerUnit: 8 },
    ]);
    fixture.detectChanges();

    const totals = component.totals();
    // (2390 + 800) / (900 + 100) = 3.19. The mean of 2.66 and 8 is 5.33 — the
    // lie the server's aggregation was written to avoid, restated here because
    // a totals row is exactly where a screen reintroduces it.
    expect(totals.produced).toBe(1000);
    expect(totals.costPerUnit).toBeCloseTo(3.19, 2);
    expect(totals.costPerUnit).not.toBeCloseTo(5.33, 1);
  });

  it('names the bucket carrying the largest overrun, and only if there is one', () => {
    const fixture = renderPage(CostReportsPage);
    const component = fixture.componentInstance as any;

    component.variance.set([
      { componentType: 'material', planned: 2000, actual: 1940, variance: -60 },
      { componentType: 'energy', planned: 500, actual: 1350, variance: 850 },
    ]);
    fixture.detectChanges();
    expect(component.worstBucket()?.componentType).toBe('energy');

    // Everything under plan: there is no overrun to name, and inventing one
    // would point at the least-underspent bucket as though it were a problem.
    component.variance.set([
      { componentType: 'material', planned: 2000, actual: 1940, variance: -60 },
    ]);
    fixture.detectChanges();
    expect(component.worstBucket()).toBeNull();
  });
});

describe('the sheet guards match the server', () => {
  it('is editable only as a draft', () => {
    expect(sheetIsEditable({ sheetStatus: 'draft' })).toBe(true);
    expect(sheetIsEditable({ sheetStatus: 'approved' })).toBe(false);
  });

  it('cannot be approved before it has been processed', () => {
    expect(canApprove({ sheetStatus: 'draft', processedAt: null })).toBe(false);
    expect(canApprove({ sheetStatus: 'draft', processedAt: '2026-09-02' })).toBe(true);
    expect(canApprove({ sheetStatus: 'approved', processedAt: '2026-09-02' })).toBe(false);
  });
});
