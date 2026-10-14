import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup } from '@angular/forms';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ItemsApi, WarehousesApi } from './data-access/inventory.api';
import { StockLotsApi, StockMovementsApi } from './data-access/stock.api';
import { StockMovementRow } from './data-access/stock.models';
import { MovementDetailsPage } from './stock-movements/movement-details-page';
import { StockMovementFormModal } from './stock-movements/stock-movement-form-modal';

/**
 * Do the stock movement screens REACT to what the user does?
 *
 * `stock-screens.smoke.spec.ts` proves they render. This proves the part a render
 * cannot see: every check below was written against a `computed` that read
 * `form.get(...).value`, which is not a signal read. Such a computed memoises on
 * its first run and never runs again, so each screen rendered correctly on open
 * and then ignored the user:
 *
 *  - the cost field stayed on an `out` adjustment, and the cost typed into it was
 *    silently dropped on save;
 *  - the "transfer unbalanced" warning was worked out once, on an empty form, and
 *    never appeared however unbalanced the lines became;
 *  - switching a draft's type to `issue` left its lines `in`, which the server
 *    refuses with a message about a direction the user never saw.
 *
 * And one that is not a computed at all: the lot picker drew an asterisk but its
 * control had no validator, so Save stayed enabled with no reel chosen.
 *
 * None of these fails `ng build` or a render. Each assertion here fails against
 * the old code — they change a control AFTER the first render, which is the one
 * thing a stale computed cannot follow.
 */

const GRANTS: Record<string, boolean> = {
  'erp_items:view': true,
  'erp_stock_lots:view': true,
  'erp_stock_movements:view': true,
  'erp_stock_movements:create': true,
  'erp_stock_movements:update': true,
  'erp_stock_movements:delete': true,
  'erp_stock_movements:post': true,
};

/** Keys render as themselves; this spec is about behaviour, not the copy. */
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

const ENUMS = {
  types: ['receipt', 'issue', 'transfer', 'adjustment'],
  statuses: ['draft', 'posted', 'reversed'],
  directions: ['in', 'out'],
  sources: ['manual'],
};

function item(tracking: 'none' | 'reel') {
  return {
    _id: tracking === 'reel' ? 'reel1' : 'bulk1',
    code: tracking === 'reel' ? 'FG-JUMBO' : 'RM-OCC',
    name: { ar: 'صنف', en: 'Item' },
    tracking,
    baseUom: { _id: 'u1', code: 'KG', name: { ar: 'كجم', en: 'kg' }, symbol: 'kg' },
  };
}

// ── the create modal ─────────────────────────────────────────────────────────

function renderModal(tracking: 'none' | 'reel' = 'none') {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: DIALOG_DATA, useValue: { value: 'new' } },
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
      { provide: StockMovementsApi, useValue: { enums: () => of(ENUMS) } },
      { provide: ItemsApi, useValue: { get: () => of(item(tracking)) } },
      { provide: StockLotsApi, useValue: { available: () => of([]) } },
    ] as any[],
  });

  const fixture = TestBed.createComponent(StockMovementFormModal);
  fixture.detectChanges();
  const form = (fixture.componentInstance as any).form as FormGroup;
  return { fixture, form, component: fixture.componentInstance as any };
}

const costField = (root: HTMLElement) => root.querySelector('[formcontrolname="unitCost"]');

describe('the create modal follows the user', () => {
  it('drops the cost field the moment an adjustment turns outward', () => {
    const { fixture, form } = renderModal();

    form.get('movementType')!.setValue('adjustment');
    fixture.detectChanges();
    // Positive control: an inward adjustment states a cost.
    expect(costField(fixture.nativeElement)).not.toBeNull();

    form.get('direction')!.setValue('out');
    fixture.detectChanges();
    // An outward one never does — the server stamps the moving average, and
    // `buildMovementLines` discards any cost on an `out` line.
    expect(costField(fixture.nativeElement)).toBeNull();

    form.get('direction')!.setValue('in');
    fixture.detectChanges();
    expect(costField(fixture.nativeElement)).not.toBeNull();
  });

  it('follows a type whose direction is decided for the user', () => {
    const { fixture, form } = renderModal();

    form.get('movementType')!.setValue('receipt');
    fixture.detectChanges();
    expect(costField(fixture.nativeElement)).not.toBeNull();

    // `applyType` sets the direction with emitEvent: false, which bypasses the
    // subscription — the mirror has to be written there as well.
    form.get('movementType')!.setValue('issue');
    fixture.detectChanges();
    expect(form.get('direction')!.value).toBe('out');
    expect(costField(fixture.nativeElement)).toBeNull();
  });

  it('requires a lot for a reel-tracked item — in the form, not just the label', () => {
    const { fixture, form, component } = renderModal('reel');

    form.get('itemId')!.setValue('reel1');
    component.onItemChange();
    fixture.detectChanges();

    expect(form.get('lotId')!.hasError('required')).toBe(true);

    // Positive control: naming the reel satisfies it.
    form.get('lotId')!.setValue('lot1');
    expect(form.get('lotId')!.hasError('required')).toBe(false);
  });

  it('does not require one for bulk stock, which must not carry a lot at all', () => {
    const { fixture, form, component } = renderModal('none');

    form.get('itemId')!.setValue('bulk1');
    component.onItemChange();
    fixture.detectChanges();

    expect(form.get('lotId')!.hasError('required')).toBe(false);
  });
});

// ── the details page ─────────────────────────────────────────────────────────

function draft(extra: Partial<StockMovementRow> = {}): StockMovementRow {
  return {
    _id: 'm9',
    code: 'SM-00900',
    date: '2026-09-01T00:00:00',
    movementType: 'transfer',
    movementStatus: 'draft',
    source: 'manual',
    description: 'Bales to the machine hall',
    lines: [
      { itemId: 'bulk1', warehouseId: 'w1', direction: 'out', quantity: 100, unitCost: 0, lineValue: 0 },
      { itemId: 'bulk1', warehouseId: 'w2', direction: 'in', quantity: 100, unitCost: 0, lineValue: 0 },
    ],
    totalValue: 0,
    status: 'active',
    ...extra,
  } as StockMovementRow;
}

async function renderPage(row: StockMovementRow) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: StockMovementsApi,
        useValue: {
          get: (): Observable<StockMovementRow> => of(row),
          enums: () => of(ENUMS),
          update: () => of(row),
          post: () => of(row),
          reverse: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: ItemsApi, useValue: { get: () => of(item('none')) } },
      {
        provide: WarehousesApi,
        useValue: { get: (id: string) => of({ _id: id, code: id.toUpperCase(), name: { ar: id, en: id } }) },
      },
      { provide: StockLotsApi, useValue: { get: () => of(null), available: () => of([]) } },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(MovementDetailsPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();

  const form = (fixture.componentInstance as any).form as FormGroup;
  return { fixture, form };
}

const UNBALANCED = 'factory.stockMovements.transferUnbalanced';

describe('the details page follows the user', () => {
  it('warns about an unbalanced transfer as soon as the lines stop matching', async () => {
    const { fixture, form } = await renderPage(draft());

    // Positive control: the loaded transfer balances, so no warning.
    expect(fixture.nativeElement.textContent).not.toContain(UNBALANCED);

    const lines = form.get('lines') as any;
    lines.at(1).get('quantity').setValue(60);
    fixture.detectChanges();

    expect(fixture.nativeElement.textContent).toContain(UNBALANCED);

    // And it clears again once the user fixes it.
    lines.at(1).get('quantity').setValue(100);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).not.toContain(UNBALANCED);
  });

  it('stamps the NEW type’s direction on every line when the type changes', async () => {
    const { fixture, form } = await renderPage(
      draft({
        movementType: 'adjustment',
        lines: [
          { itemId: 'bulk1', warehouseId: 'w1', direction: 'in', quantity: 5, unitCost: 3, lineValue: 15 },
        ],
      } as Partial<StockMovementRow>),
    );

    form.get('movementType')!.setValue('issue');
    fixture.detectChanges();

    // An issue books stock OUT. Left `in`, the save succeeds and the post is
    // refused with `movementDirectionInvalid` about a control the user never saw.
    expect((form.get('lines') as any).at(0).get('direction').value).toBe('out');
  });
});
