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
import { CuttingOrdersApi } from './data-access/slitting.api';
import { CuttingOrderDetailsPage } from './cutting-orders/cutting-order-details-page';
import { CuttingOrderFormModal } from './cutting-orders/cutting-order-form-modal';
import { CuttingOrdersPage } from './cutting-orders/cutting-orders-page';
import { CuttingPatternFormModal } from './cutting-patterns/cutting-pattern-form-modal';
import { CuttingPatternsPage } from './cutting-patterns/cutting-patterns-page';
import {
  fitsWidth,
  outputWeightOf,
  parentWidthOf,
  rollCountOf,
  trimWeightOf,
  trimWidthOf,
  usedWidthOf,
  weightPerRoll,
  yieldPercentOf,
  yieldTone,
  WIDTH_EPSILON,
} from './data-access/slitting.models';

/**
 * The slitting screens render, and the fit arithmetic they compute live agrees
 * with the server's.
 *
 * The rendering half is the check that would have caught
 * `formControlName="name.ar"` before a user did. The arithmetic half matters
 * more here than anywhere else in the product: the cutting form's whole purpose
 * is to answer "does this fit" *while somebody types*, and a client that
 * answered it differently from the server would either refuse a save that would
 * have succeeded or promise one that fails — at a machine, with a reel already
 * on the shaft.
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

describe('slitting screens render', () => {
  it('the pattern catalogue renders', () => {
    const fixture = renderPage(CuttingPatternsPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the cut log renders', () => {
    const fixture = renderPage(CuttingOrdersPage);
    expect(fixture.nativeElement.childElementCount).toBeGreaterThan(0);
  });

  it('the pattern form opens, with one empty cut', () => {
    const fixture = openModal(CuttingPatternFormModal);
    const component = fixture.componentInstance as any;
    // The bilingual name is a GROUP: `formControlName="name.ar"` is not a path
    // and throws while rendering, which is how this whole family of screens
    // was once broken.
    expect(component.form.get('name.ar')).toBeTruthy();
    expect(component.form.get('name.en')).toBeTruthy();
    expect(component.lines.length).toBe(1);
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  /**
   * The dialog raises ONE cut. The pattern, the rest of the cuts and the trim
   * arithmetic belong to the order's own page.
   */
  it('the cutting order form opens, with the cut inline rather than a grid', () => {
    const fixture = openModal(CuttingOrderFormModal);
    const component = fixture.componentInstance as any;
    expect(component.form.get('parentLotId')).toBeTruthy();
    expect(component.form.get('width')).toBeTruthy();
    expect(component.form.get('lines')).toBeNull();
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('a reel passed in is pre-selected', () => {
    const fixture = openModal(CuttingOrderFormModal, {
      parentLotId: '6a93000000000000000000cc',
    });
    expect(
      (fixture.componentInstance as any).form.get('parentLotId')?.value,
    ).toBe('6a93000000000000000000cc');
  });
});

describe('the pattern form derives its total', () => {
  it('sums width × count, and never stores it', () => {
    const fixture = openModal(CuttingPatternFormModal);
    const component = fixture.componentInstance as any;

    component.lines.at(0).patchValue({ width: 550, count: 4 });
    component.addLine();
    component.lines.at(1).patchValue({ width: 400, count: 1 });
    fixture.detectChanges();

    expect(component.totalWidth()).toBe(2600);
    expect(component.rollCount()).toBe(5);
    expect(component.lineTotal(0)).toBe(2200);
    expect(component.lineTotal(1)).toBe(400);
  });

  it('warns past `designedForWidth` — and does not refuse', () => {
    const fixture = openModal(CuttingPatternFormModal);
    const component = fixture.componentInstance as any;

    component.lines.at(0).patchValue({ width: 900, count: 3 });
    component.form.patchValue({ designedForWidth: 2200 });
    fixture.detectChanges();

    expect(component.exceedsDesign()).toBe(true);
    // A NEGATIVE trim, not a clamped zero: "over by 500" is the useful reading.
    expect(component.designTrim()).toBe(-500);
    // The label is not a constraint, so nothing here invalidates the form.
    expect(component.form.get('designedForWidth')?.valid).toBe(true);
  });

  it('the last cut cannot be removed — the server requires one', () => {
    const fixture = openModal(CuttingPatternFormModal);
    const component = fixture.componentInstance as any;

    component.removeLine(0);
    expect(component.lines.length).toBe(1);
  });
});

const DRAFT_CUT = {
  _id: 'c1',
  code: 'CO-00001',
  parentLotId: 'lot1',
  cuttingDate: '2026-09-02T00:00:00',
  cuttingStatus: 'draft',
  lines: [{ itemId: 'i1', width: 0, count: 1 }],
  status: 'active',
};

/**
 * The cutting order's own page, on a draft.
 *
 * The fit arithmetic moved here when the cut was split: the dialog raises one
 * cut, and working out what fits, what is trim and what the yield is happens
 * where the planner can see all three at once.
 */
function renderCut() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: providers([
      {
        provide: ActivatedRoute,
        useValue: { paramMap: of(convertToParamMap({ id: 'c1' })) },
      },
      {
        provide: CuttingOrdersApi,
        useValue: { get: () => of(DRAFT_CUT), update: () => of(DRAFT_CUT) },
      },
    ]),
  });
  const fixture = TestBed.createComponent(CuttingOrderDetailsPage);
  fixture.detectChanges();
  return fixture;
}

describe('the cutting form answers the fit live', () => {
  /** Keys a reel in without the network, as the picker's callback would. */
  function withReel(fixture: any, width: number, weight: number) {
    fixture.componentInstance.parentWidth.set(width);
    fixture.componentInstance.parentWeight.set(weight);
  }

  it('accepts an exact fit — the commonest pattern a mill runs', () => {
    const fixture = renderCut();
    const component = fixture.componentInstance as any;
    withReel(fixture, 2200, 4000);

    component.lines.at(0).patchValue({ width: 550, count: 4 });
    fixture.detectChanges();

    expect(component.usedWidth()).toBe(2200);
    expect(component.fits()).toBe(true);
    expect(component.trimWidth()).toBe(0);
    expect(component.outputWeight()).toBe(4000);
    expect(component.trimWeight()).toBe(0);
    expect(component.yieldPercent()).toBe(100);
  });

  it('refuses three 900s off a 2,200 — and says by how much', () => {
    const fixture = renderCut();
    const component = fixture.componentInstance as any;
    withReel(fixture, 2200, 4000);

    component.lines.at(0).patchValue({ width: 900, count: 3 });
    fixture.detectChanges();

    expect(component.usedWidth()).toBe(2700);
    expect(component.fits()).toBe(false);
    expect(component.trimWidth()).toBe(-500);
  });

  it('prices the trim as a difference, never as an input', () => {
    const fixture = renderCut();
    const component = fixture.componentInstance as any;
    withReel(fixture, 2200, 4000);

    // 1,900 mm of product off a 2,200 mm reel: 300 mm of trim.
    component.lines.at(0).patchValue({ width: 950, count: 2 });
    fixture.detectChanges();

    expect(component.trimWidth()).toBe(300);
    // Weight follows width: 1,900 / 2,200 of 4,000 kg.
    expect(component.outputWeight()).toBeCloseTo(3454.544, 2);
    expect(component.trimWeight()).toBeCloseTo(545.456, 2);
    expect(component.yieldPercent()).toBeCloseTo(86.36, 1);
    // Nothing on the form takes a trim: it is arithmetic, not a field.
    expect(component.form.get('trimWidth')).toBeNull();
    expect(component.form.get('trimWeight')).toBeNull();
  });

  it('a weighed roll wins over the derived one, per row', () => {
    const fixture = renderCut();
    const component = fixture.componentInstance as any;
    withReel(fixture, 2200, 4000);

    component.lines.at(0).patchValue({ width: 1100, count: 1, weightPerRoll: 1850 });
    component.addLine();
    component.lines.at(1).patchValue({ width: 1100, count: 1 });
    fixture.detectChanges();

    expect(component.rollWeight(0)).toBe(1850);
    expect(component.rollWeight(1)).toBe(2000);
    expect(component.outputWeight()).toBe(3850);
  });

  it('is read-only with nothing keyed, rather than dividing by nothing', () => {
    const fixture = renderCut();
    const component = fixture.componentInstance as any;

    // No reel chosen: the fit cannot be answered, and it says so rather than
    // reporting a confident `true`.
    expect(component.fits()).toBe(false);
    expect(component.yieldPercent()).toBeNull();
  });
});

describe('the arithmetic matches the server', () => {
  it('tolerates one millimetre, as `WIDTH_EPSILON` does', () => {
    expect(WIDTH_EPSILON).toBe(1);
    expect(fitsWidth(2200.5, 2200)).toBe(true);
    expect(fitsWidth(2202, 2200)).toBe(false);
    // Nothing fits a reel of no width — the server refuses the post outright.
    expect(fitsWidth(100, 0)).toBe(false);
  });

  it('sums and counts the lines', () => {
    const lines = [
      { width: 550, count: 4 },
      { width: 400, count: 2 },
    ];
    expect(usedWidthOf(lines)).toBe(3000);
    expect(rollCountOf(lines)).toBe(6);
    expect(usedWidthOf(undefined)).toBe(0);
    expect(rollCountOf(undefined)).toBe(0);
  });

  it('divides a reel by WIDTH, not by roll count', () => {
    // A slitter cuts the whole length, so 550 off 2,200 is a quarter of the
    // weight however many such rolls come off.
    expect(weightPerRoll({ width: 550 }, 2200, 4000)).toBe(1000);
    expect(weightPerRoll({ width: 1100 }, 2200, 4000)).toBe(2000);
    // A weighed figure wins; a zero does not, being a gap rather than a claim.
    expect(weightPerRoll({ width: 550, weightPerRoll: 980 }, 2200, 4000)).toBe(980);
    expect(weightPerRoll({ width: 550, weightPerRoll: 0 }, 2200, 4000)).toBe(1000);
  });

  it('reads a reel width from `measured` before its own column', () => {
    // The measured actual is what the reel IS; `width` is what it was meant
    // to be, and quality control is the comparison of the two.
    expect(parentWidthOf({ width: 2200, measured: { width: 2185 } })).toBe(2185);
    expect(parentWidthOf({ width: 2200 })).toBe(2200);
    expect(parentWidthOf(null)).toBe(0);
  });

  it('derives trim and yield, and returns null with nothing to divide by', () => {
    expect(trimWidthOf(2200, 2200)).toBe(0);
    expect(trimWidthOf(2700, 2200)).toBe(-500);
    expect(trimWeightOf(3800, 4000)).toBe(200);
    expect(yieldPercentOf(3800, 4000)).toBe(95);
    expect(yieldPercentOf(3800, 0)).toBeNull();
  });

  it('colours a yield without ever refusing one', () => {
    // Advisory only: a mill takes a wide trim on a damaged edge deliberately.
    expect(yieldTone(97)).toBe('success');
    expect(yieldTone(90)).toBe('warning');
    expect(yieldTone(70)).toBe('error');
    expect(yieldTone(null)).toBe('neutral');
  });

  it('sums output weight across mixed rows', () => {
    const lines = [
      { width: 1100, count: 1, weightPerRoll: 1850 },
      { width: 550, count: 2 },
    ];
    expect(outputWeightOf(lines, 2200, 4000)).toBe(3850);
  });
});
