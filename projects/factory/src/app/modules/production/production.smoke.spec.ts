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
import { ProductionOrderFormModal } from './production-orders/production-order-form-modal';
import { ProductionOrderPage } from './production-orders/production-order-page';
import { ProductionOrdersPage } from './production-orders/production-orders-page';
import { ProductionOrdersApi } from './data-access/production.api';
import { ProductionRunFormModal } from './production-runs/production-run-form-modal';
import { ProductionRunsPage } from './production-runs/production-runs-page';

/**
 * Does every production screen actually open?
 *
 * The check that would have caught `formControlName="name.ar"` before a user
 * did: the template type-checks, `ng build` is clean, and a unit test over pure
 * helpers never instantiates a component — only rendering sees a runtime throw,
 * and when one happens the user gets a blank dialog with nothing to report.
 *
 * Written alongside the screens rather than after a bug report, and covering all
 * four rather than one representative.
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

/** `{ value: 'new' }` is exactly what every Add button passes. */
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

describe('production screens render', () => {
  it('the order board renders', () => {
    const fixture = renderPage(ProductionOrdersPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the run log renders', () => {
    const fixture = renderPage(ProductionRunsPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the order form opens', () => {
    const fixture = openModal(ProductionOrderFormModal);
    const form = (fixture.componentInstance as any).form;
    expect(form.get('productId'), 'productId missing').toBeTruthy();
    expect(form.get('targetQuantity'), 'targetQuantity missing').toBeTruthy();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('the run sheet opens', () => {
    const fixture = openModal(ProductionRunFormModal);
    const form = (fixture.componentInstance as any).form;
    expect(form.get('productionOrderId')).toBeTruthy();
    expect(form.get('productionStageId')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('the run sheet is NOT in the create dialog', () => {
    // The sheet is rendered from the stage's declaration, and that declaration
    // is read on the run's own page. A run is STARTED here — order, stage,
    // machine — and filled in over the hours that follow, so the panels never
    // belonged in a dialog opened before any of it had happened.
    const fixture = openModal(ProductionRunFormModal);
    const form = (fixture.componentInstance as any).form;

    expect(form.get('inputs')).toBeNull();
    expect(form.get('outputs')).toBeNull();
    expect(form.get('wastes')).toBeNull();
  });

  it('the board pre-selects an order when one is passed in', () => {
    // The board links here with `?orderId=`, so recording a run against a known
    // order is one click rather than a search in a picker.
    const fixture = openModal(ProductionRunFormModal, { orderId: '6a93000000000000000000aa' });
    const form = (fixture.componentInstance as any).form;
    expect(form.get('productionOrderId')?.value).toBe('6a93000000000000000000aa');
  });
});

/**
 * The two-stage order flow.
 *
 * Raising an order and finishing one are different jobs done by different
 * people hours apart, so they are a small modal and a whole page. These pin
 * both halves: that the modal stays small, and that the page renders a RECORD
 * rather than a disabled form once the order is past draft.
 */

function orderRow(overrides: Record<string, unknown> = {}) {
  return {
    _id: '6a93000000000000000000ff',
    code: 'PRO-00007',
    productId: '6a93000000000000000000a1',
    product: { _id: '6a93000000000000000000a1', code: 'TL120', name: { ar: 'تست لاينر', en: 'Testliner' } },
    productionLineId: '6a93000000000000000000b1',
    productionLine: { _id: '6a93000000000000000000b1', code: 'PM1', name: { ar: 'ماكينة ١', en: 'PM1' } },
    targetQuantity: 20,
    producedQuantity: 0,
    wasteQuantity: 0,
    orderDate: '2026-09-05T00:00:00.000Z',
    plannedStart: '2026-09-06T06:00:00.000Z',
    operatorIds: [],
    orderStatus: 'draft',
    ...overrides,
  };
}

function renderOrderPage(row: Record<string, unknown>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: String(row['_id']) })) },
      },
      {
        provide: ProductionOrdersApi,
        useValue: { get: () => of(row), plan: () => of(null) },
      },
    ]),
  });

  const fixture = TestBed.createComponent(ProductionOrderPage);
  fixture.detectChanges();
  return fixture;
}

describe('an order is raised in a modal and finished on a page', () => {
  /**
   * The whole point of the split. Sales knows the product, the line and how
   * much; asking them for a planned start and three sheet targets means asking
   * them to invent planning data, and invented planning data is worse than
   * none because the planner then has to work out which fields to believe.
   */
  it('the create modal collects only what the server requires', () => {
    const fixture = openModal(ProductionOrderFormModal);
    const form = (fixture.componentInstance as any).form;

    expect(Object.keys(form.controls).sort()).toEqual([
      'productId',
      'productionLineId',
      'targetQuantity',
    ]);
  });

  it('the create modal starts invalid, so the save button starts disabled', () => {
    const fixture = openModal(ProductionOrderFormModal);
    expect((fixture.componentInstance as any).store.valid()).toBe(false);
  });

  it('a draft order renders an editable form', () => {
    const fixture = renderOrderPage(orderRow());

    expect((fixture.componentInstance as any).readOnly()).toBe(false);
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  /**
   * A disabled input still reads as an input. The server refuses the PATCH on
   * anything past draft, so a form here would be an invitation that cannot be
   * accepted — and somebody has to try, fail, and infer the rule.
   */
  it('a cancelled order renders as text, with no form at all', () => {
    const fixture = renderOrderPage(orderRow({ orderStatus: 'cancelled' }));

    expect((fixture.componentInstance as any).readOnly()).toBe(true);
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
    expect(fixture.nativeElement.querySelectorAll('app-view-field').length).toBeGreaterThan(0);
  });

  it('a released order is a record too', () => {
    const fixture = renderOrderPage(orderRow({ orderStatus: 'released' }));

    expect((fixture.componentInstance as any).readOnly()).toBe(true);
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });

  /**
   * `plannedStart` is a datetime and the form must round-trip it.
   *
   * The modal this replaced did `plannedStart.slice(0, 10)`, which threw the
   * time away: an 06:00 start and an 18:00 start became the same day, and on a
   * shift boundary that is the entire measurement.
   */
  it('keeps the time on a planned start', () => {
    const fixture = renderOrderPage(orderRow());
    const value = (fixture.componentInstance as any).form.get('plannedStart').value;

    expect(value, 'the time was sliced off').toMatch(/T\d{2}:\d{2}:\d{2}$/);
  });
});

/**
 * The page is built from `sa-card`, and one of its parts is PROJECTED.
 *
 * A wrong projection selector is the failure that renders in the wrong place
 * and errors nowhere — the same class as `modalFooter` vs `modal-footer`, which
 * shipped on two stock modals. The recipe chip goes on `[title-end]`, which
 * `sa-card` places on the header row beside the title; misspelt, it silently
 * falls into the card BODY above the table.
 */
describe('the order page is built from cards', () => {
  it('gives every section a card of its own', () => {
    const fixture = renderOrderPage(orderRow());
    const titles = Array.from(
      fixture.nativeElement.querySelectorAll('sa-card'),
      (card: any) => card.getAttribute('title'),
    );

    // The header card carries no title; the order and targets cards do.
    expect(titles.length).toBeGreaterThanOrEqual(3);
    expect(fixture.nativeElement.querySelectorAll('fieldset').length).toBe(0);
  });

  it('puts the recipe version on the plan card HEADER, not in its body', () => {
    const fixture = renderOrderPage(
      orderRow({
        recipe: { _id: 'r1', code: 'REC-TL120' },
        recipeVersion: 3,
      }),
    );

    const projected = fixture.nativeElement.querySelector('sa-card [title-end]');
    expect(projected).not.toBeNull();
    expect(projected.textContent).toContain('REC-TL120');
    expect(projected.textContent).toContain('v3');
  });

  /**
   * The record view says "you cannot edit this" ONCE — in the card's own
   * description. It used to say it again in a banner directly underneath.
   */
  it('does not repeat the read-only notice', () => {
    const fixture = renderOrderPage(orderRow({ orderStatus: 'cancelled' }));
    const text = fixture.nativeElement.textContent as string;

    const occurrences = text.split('factory.productionOrders.readOnly').length - 1;
    expect(occurrences).toBe(1);
  });
});
