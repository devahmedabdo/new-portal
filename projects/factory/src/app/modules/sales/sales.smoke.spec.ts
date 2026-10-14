import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DeliveryNotesApi } from './data-access/sales.api';
import { DeliveryNoteDetailsPage } from './delivery-notes/delivery-note-details-page';
import { DeliveryNoteFormModal } from './delivery-notes/delivery-note-form-modal';
import { DeliveryNotesPage } from './delivery-notes/delivery-notes-page';
import { ProductSpecFormModal } from './product-specs/product-spec-form-modal';
import { ProductSpecsPage } from './product-specs/product-specs-page';
import { SalesOrderFormModal } from './sales-orders/sales-order-form-modal';
import { SalesOrdersPage } from './sales-orders/sales-orders-page';
import { SalesReturnFormModal } from './sales-returns/sales-return-form-modal';
import { SalesReturnsPage } from './sales-returns/sales-returns-page';
import {
  boundLabel,
  isOverDelivered,
  linesTotalOf,
  missingBounds,
  netWeightOf,
  outstandingOf,
  progressOf,
  requiredBoundsFor,
  tareAboveGross,
  verdictTone,
  WEIGHT_TOLERANCE_KG,
  weighbridgeAgrees,
} from './data-access/sales.models';

/**
 * The sales screens render, and the arithmetic they mirror is the server's.
 *
 * The rendering half is the check that would have caught
 * `formControlName="name.ar"` before a user did. The arithmetic half matters
 * because two of these figures are shown live and enforced remotely: the
 * weighbridge tolerance decides whether a despatch will post, and the progress
 * label decides whether an order reads as finished.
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

const DRAFT_NOTE = {
  _id: 'n1',
  code: 'DN-00001',
  partnerId: 'p1',
  deliveryDate: '2026-09-02T00:00:00',
  deliveryStatus: 'draft',
  lines: [{ itemId: 'i1', quantity: 0, lineTotal: 0 }],
  totalAmount: 0,
  netWeight: 0,
  status: 'active',
};

/**
 * The despatch note's own page, on a draft.
 *
 * The weighbridge arithmetic lives here now: the dialog raises the note when
 * the load is picked, and the lorry is weighed at the gate afterwards. Every
 * assertion below is about the same functions the server uses.
 */
function renderNote() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: 'n1' })) },
      },
      {
        provide: DeliveryNotesApi,
        useValue: { get: () => of(DRAFT_NOTE), update: () => of(DRAFT_NOTE) },
      },
    ]),
  });
  const fixture = TestBed.createComponent(DeliveryNoteDetailsPage);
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

describe('sales screens render', () => {
  it('the order book renders', () => {
    expect(renderPage(SalesOrdersPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the despatch log renders', () => {
    expect(renderPage(DeliveryNotesPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the returns log renders', () => {
    expect(renderPage(SalesReturnsPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the specification catalogue renders', () => {
    expect(renderPage(ProductSpecsPage).nativeElement.childElementCount).toBeGreaterThan(0);
  });

  /**
   * The create dialogs collect ONE line and nothing that happens later.
   *
   * The grids, the weighbridge and the terms moved to each document's own page
   * when they were split: a despatch is raised when the load is picked, and the
   * lorry is weighed at the gate afterwards.
   */
  it('the order form opens, with the line inline rather than a grid', () => {
    const fixture = openModal(SalesOrderFormModal);
    const component = fixture.componentInstance as any;
    expect(component.form.get('partnerId')).toBeTruthy();
    expect(component.form.get('itemId')).toBeTruthy();
    expect(component.form.get('lines')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('the despatch form opens, and leaves the weighbridge to the page', () => {
    const fixture = openModal(DeliveryNoteFormModal);
    const component = fixture.componentInstance as any;
    expect(component.form.get('partnerId')).toBeTruthy();
    expect(component.form.get('grossWeight')).toBeNull();
    expect(component.form.get('lines')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('an order passed in is pre-selected on the despatch form', () => {
    const fixture = openModal(DeliveryNoteFormModal, {
      fromOrder: '6a93000000000000000000dd',
    });
    expect(
      (fixture.componentInstance as any).form.get('salesOrderId')?.value,
    ).toBe('6a93000000000000000000dd');
  });

  it('the return form opens, and the reason is required', () => {
    const fixture = openModal(SalesReturnFormModal);
    const component = fixture.componentInstance as any;
    const reason = component.form.get('reason');
    expect(reason).toBeTruthy();
    // A return with no reason is a stock adjustment wearing a customer's name.
    expect(reason.valid).toBe(false);
    expect(component.form.get('itemId')).toBeTruthy();
  });

  it('a note passed in is pre-selected on the return form', () => {
    const fixture = openModal(SalesReturnFormModal, {
      noteId: '6a93000000000000000000ee',
    });
    expect(
      (fixture.componentInstance as any).form.get('deliveryNoteId')?.value,
    ).toBe('6a93000000000000000000ee');
  });

  it('the specification dialog opens, and asks only who and what', () => {
    /*
     * The tolerances moved to the details page, deliberately.
     *
     * A specification is negotiated rather than filled in: the customer and the
     * item identify the version series and can never be corrected afterwards,
     * while the tolerances are agreed one instrument at a time. Asking for them
     * here asked somebody to invent the ones they had not got — and an invented
     * tolerance is worse than an absent one, because the line will be trusted.
     *
     * So this asserts the dialog has NO line editor. The bounds arithmetic that
     * used to be tested here now lives in `product-specs/product-specs.smoke.spec.ts`,
     * against the page that owns it.
     */
    const fixture = openModal(ProductSpecFormModal);
    const component = fixture.componentInstance as any;
    expect(component.form.get('partnerId')).toBeTruthy();
    expect(component.form.get('itemId')).toBeTruthy();
    expect(component.form.get('widths')).toBeTruthy();
    expect(component.form.get('lines')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });
});

describe('the weighbridge panel mirrors the server', () => {
  function withWeights(fixture: any, gross: number | null, tare: number | null) {
    fixture.componentInstance.form.patchValue({
      grossWeight: gross,
      tareWeight: tare,
    });
    fixture.detectChanges();
  }

  it('derives the net, and never takes one', () => {
    const fixture = renderNote();
    const component = fixture.componentInstance as any;
    withWeights(fixture, 27000, 15000);

    expect(component.netWeight()).toBe(12000);
    // The two weighings are the facts. A net beside them would be a third
    // figure free to contradict both, so there is no control for it.
    expect(component.form.get('netWeight')).toBeNull();
  });

  it('agrees inside the tolerance and disagrees outside it', () => {
    const fixture = renderNote();
    const component = fixture.componentInstance as any;
    withWeights(fixture, 27000, 15000);

    component.lines.at(0).patchValue({ quantity: 11995 });
    fixture.detectChanges();
    expect(component.agrees()).toBe(true);

    component.lines.at(0).patchValue({ quantity: 11000 });
    fixture.detectChanges();
    expect(component.agrees()).toBe(false);
    expect(component.weightGap()).toBe(-1000);
  });

  it('says NOTHING when no weight was taken', () => {
    const fixture = renderNote();
    const component = fixture.componentInstance as any;
    component.lines.at(0).patchValue({ quantity: 500 });
    fixture.detectChanges();

    // A pallet of sheets is counted rather than weighed, and the server skips
    // the check entirely — warning here would warn about the normal case.
    expect(component.agrees()).toBeNull();
  });

  it('catches a tare above the gross', () => {
    const fixture = renderNote();
    const component = fixture.componentInstance as any;
    withWeights(fixture, 15000, 26000);
    expect(component.tareTooHigh()).toBe(true);
  });
});

/*
 * The bounds arithmetic moved with the line editor.
 *
 * It is asserted against `ProductSpecDetailsPage` in
 * `product-specs/product-specs.smoke.spec.ts` — unchanged, because the rule did
 * not change, only the screen that carries it.
 */

describe('the arithmetic matches the server', () => {
  it('copies the weighbridge tolerance exactly', () => {
    // A stricter figure would warn about a load that posts cleanly; a looser
    // one would stay quiet about a load that will be refused.
    expect(WEIGHT_TOLERANCE_KG).toBe(10);
    expect(weighbridgeAgrees(12000, 11990)).toBe(true);
    expect(weighbridgeAgrees(12000, 11989)).toBe(false);
    expect(weighbridgeAgrees(0, 500)).toBeNull();
  });

  it('derives the net only where a weighing exists', () => {
    expect(netWeightOf(27000, 15000)).toBe(12000);
    expect(netWeightOf(null, null)).toBe(0);
    expect(tareAboveGross(15000, 26000)).toBe(true);
    expect(tareAboveGross(null, null)).toBe(false);
  });

  it('sums the lines', () => {
    expect(linesTotalOf([{ quantity: 12000 }, { quantity: 500 }])).toBe(12500);
    expect(linesTotalOf(undefined)).toBe(0);
  });

  it('never reports a negative outstanding', () => {
    expect(outstandingOf({ quantity: 12000, deliveredQuantity: 10000 })).toBe(2000);
    // Over-delivered: owed is zero, not minus two tons.
    expect(outstandingOf({ quantity: 12000, deliveredQuantity: 14000 })).toBe(0);
  });

  it('does NOT clamp progress, and flags over-delivery', () => {
    expect(progressOf({ quantity: 12000, deliveredQuantity: 10000 })).toBe(83.3);
    // The label must show it. Clipping to 100 would hide the variance the
    // salesman opens the screen for; the BAR is clamped where it is drawn.
    expect(progressOf({ quantity: 12000, deliveredQuantity: 14000 })).toBe(116.7);
    expect(isOverDelivered({ quantity: 12000, deliveredQuantity: 14000 })).toBe(true);
    expect(isOverDelivered({ quantity: 12000, deliveredQuantity: 12000 })).toBe(false);
  });

  it('knows which bounds each mode needs', () => {
    expect(requiredBoundsFor('symmetric')).toEqual(['target', 'tolerance']);
    expect(requiredBoundsFor('range')).toEqual(['minValue', 'maxValue']);
    expect(requiredBoundsFor('minimum')).toEqual(['minValue']);
    expect(requiredBoundsFor('maximum')).toEqual(['maxValue']);
    expect(missingBounds({ toleranceMode: 'range', minValue: 6 })).toEqual([
      'maxValue',
    ]);
  });

  it('prints a bound the way a spec sheet does', () => {
    expect(
      boundLabel({ toleranceMode: 'symmetric', target: 120, tolerance: 5, unit: 'g/m2' }),
    ).toBe('120 ± 5 g/m2');
    expect(boundLabel({ toleranceMode: 'range', minValue: 6, maxValue: 9 })).toBe('6 – 9');
    expect(boundLabel({ toleranceMode: 'minimum', minValue: 22 })).toBe('≥ 22');
    expect(boundLabel({ toleranceMode: 'maximum', maxValue: 12 })).toBe('≤ 12');
  });

  it('colours `not_measured` NEUTRAL, not as a pass or a fail', () => {
    // It is neither: colouring it as either would state something the
    // laboratory never said.
    expect(verdictTone('pass')).toBe('success');
    expect(verdictTone('fail')).toBe('error');
    expect(verdictTone('not_measured')).toBe('neutral');
  });
});
