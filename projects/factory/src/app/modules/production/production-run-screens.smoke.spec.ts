import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ProductionStagesApi } from '../manufacturing/data-access/manufacturing.api';
import { ProductionRunsApi } from './data-access/production.api';
import { ProductionRunRow } from './data-access/production.models';
import { ProductionRunDetailsPage } from './production-runs/production-run-details-page';
import { ProductionRunFormModal } from './production-runs/production-run-form-modal';

/**
 * Does the shift sheet render — and is it still generated from the STAGE?
 *
 * The sheet's whole design is that the stage declares what it consumes,
 * produces, wastes and measures, and the page renders exactly that. Every one of
 * those panels sits behind an `@if` on a flag fetched AFTER the run loads, so a
 * page that fails to read the declaration renders a sheet with no panels at all
 * and errors nowhere — which is the failure this spec exists to catch.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const GRANTS: Record<string, boolean> = {
  'erp_production_runs:view': true,
  'erp_production_runs:create': true,
  'erp_production_runs:update': true,
  'erp_production_runs:delete': true,
  'erp_production_runs:post': true,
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

const MODAL_DIALOG = (data: Record<string, unknown>) => [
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

/** A stage that does all three, and asks for one reading. */
const STAGE = {
  _id: 's1',
  code: 'PULPING',
  consumesInput: true,
  producesOutput: true,
  producesWaste: true,
  isQualityCheckpoint: true,
  measurements: [
    {
      key: 'consistency',
      label: { ar: 'قوام', en: 'Consistency' },
      dataType: 'number',
      min: 3,
      max: 6,
    },
  ],
};

function run(extra: Record<string, unknown> = {}): ProductionRunRow {
  return {
    _id: 'run1',
    code: 'PR-00019',
    productionOrderId: 'po1',
    productionStageId: 's1',
    runStatus: 'draft',
    startedAt: '2026-09-02T06:00:00',
    inputs: [{ itemId: 'i1', quantity: 12000 }],
    outputs: [{ itemId: 'i2', quantity: 11000, measured: { gsm: 140 } }],
    wastes: [{ wasteTypeId: 'w1', quantity: 400 }],
    measurements: { consistency: 4.2 },
    status: 'active',
    ...extra,
  } as unknown as ProductionRunRow;
}

describe('the shift sheet create modal opens', () => {
  function openModal(data: Record<string, unknown>) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [...BASE(), ...MODAL_DIALOG(data)] as any[],
    });

    const fixture = TestBed.createComponent(ProductionRunFormModal);
    fixture.detectChanges();
    return fixture;
  }

  it('renders the fields the server actually demands, and not the sheet', () => {
    const fixture = openModal({ value: 'new' });
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('sa-modal-shell [modalFooter]')).not.toBeNull();
    // The sheet itself belongs to the run's own page.
    expect(form.get('inputs')).toBeNull();
    expect(form.get('outputs')).toBeNull();
    expect(form.get('wastes')).toBeNull();
  });

  /** The board links here with `?orderId=`, so the order is one click. */
  it('pre-selects the order the board sent it', () => {
    const fixture = openModal({ value: 'new', orderId: 'po1' });
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(form.get('productionOrderId').value).toBe('po1');
  });
});

function renderRunPage(row: ProductionRunRow, stage: unknown = STAGE) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...BASE(),
      { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: row._id })) } },
      {
        provide: ProductionRunsApi,
        useValue: {
          get: (): Observable<ProductionRunRow> => of(row),
          update: () => of(row),
          post: () => of(row),
          reverse: () => of(row),
          remove: () => of(null),
        },
      },
      { provide: ProductionStagesApi, useValue: { get: () => of(stage) } },
    ] as any[],
  });

  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(ProductionRunDetailsPage);
  fixture.detectChanges();
  return fixture;
}

/**
 * The three changes to the shift sheet: who ran it, how a line looks, and where
 * the save bar is.
 */
describe('the shift sheet records who ran it', () => {
  it('offers an operator picker, and it takes more than one', () => {
    /*
     * The gap this pins, and it shipped.
     *
     * `operatorIds` was on the payload and in the server's schema from the
     * start, and rendered on NO screen — so every run in the books said nobody
     * made it. Nothing failed: the save succeeded, the field was simply never
     * sent. The same dead-control class as `goodsReceiptIds` on the purchase
     * invoice, and equally invisible to the compiler and the i18n checker.
     */
    const fixture = renderRunPage(run());
    const picker = fixture.debugElement.query(
      By.css('[formcontrolname="operatorIds"]'),
    );

    expect(picker).not.toBeNull();
    // Asked of the COMPONENT, not of an `ng-reflect-*` attribute: those are a
    // debug-mode convenience that a production build does not emit, so a test
    // resting on one passes for a reason unrelated to the binding.
    expect(picker.componentInstance.multiple()).toBe(true);
  });

  it('loads the operators a run already names, and sends them back', () => {
    const fixture = renderRunPage(run({ operatorIds: ['emp1', 'emp2'] }));
    const form = (fixture.componentInstance as any).form;

    expect(form.get('operatorIds').value).toEqual(['emp1', 'emp2']);
  });

  it('says nothing rather than claiming nobody, when none is named', () => {
    // `[]` would be a claim that the run had no operators, which is a different
    // statement from not saying. The submit omits the key instead.
    const fixture = renderRunPage(run());
    const form = (fixture.componentInstance as any).form;

    expect(form.get('operatorIds').value).toEqual([]);
  });
});

describe('the shift sheet layout', () => {
  it('lays every line out as a fieldset, in all three panels', () => {
    // One row per panel in the fixture: consumed, produced, wasted.
    const fixture = renderRunPage(run());
    const el = fixture.nativeElement as HTMLElement;

    expect(el.querySelectorAll('fieldset').length).toBe(3);
    // And each names itself, so a labelled group is not a bare box.
    expect(el.querySelectorAll('fieldset legend').length).toBe(3);
  });

  it('carries the floating save bar, not a button at the foot', () => {
    /*
     * `mode="embedded"` renders a plain row wherever the form ends — which on
     * this page is below three line arrays and every declared reading. The
     * default `toolbar` pins to the viewport and carries the change stack.
     */
    const fixture = renderRunPage(run());
    const bar = (fixture.nativeElement as HTMLElement).querySelector('app-form-save-bar');

    expect(bar).not.toBeNull();
    expect(bar!.getAttribute('mode')).toBeNull();
    expect(bar!.getAttribute('ng-reflect-mode')).not.toBe('embedded');
  });

  it('offers no save bar at all on a posted run', () => {
    // It has moved material out of the store; the server refuses the PATCH.
    const fixture = renderRunPage(run({ runStatus: 'posted', postedAt: '2026-09-02T14:00:00' }));

    expect(
      (fixture.nativeElement as HTMLElement).querySelector('app-form-save-bar'),
    ).toBeNull();
  });
});

describe('the shift sheet detail page renders', () => {
  it('renders the sheet with the panels the stage declares', () => {
    const fixture = renderRunPage(run());
    const text = fixture.nativeElement.textContent as string;

    expect(text).toContain('PR-00019');
    expect(text).toContain('PULPING');
    expect(fixture.nativeElement.querySelector('form')).not.toBeNull();

    /*
     * The PANELS, not their labels. The KPI row carries the same three strings
     * and renders whatever the stage says, so asserting on the text would pass
     * with every panel missing — which is the failure this test is for. Each
     * panel is a `<fieldset formArrayName="…">`.
     */
    const panels = Array.from(
      fixture.nativeElement.querySelectorAll('[formArrayName]'),
      (el: any) => el.getAttribute('formArrayName'),
    );
    expect(panels.sort()).toEqual(['inputs', 'outputs', 'wastes']);
  });

  /**
   * The panels come from the FLAGS. A stage that only measures gets no line
   * panels at all — and sending one it does not declare is refused server-side,
   * so offering it would be offering a save that fails.
   */
  it('renders no line panels for a stage that declares none', () => {
    const fixture = renderRunPage(run({ inputs: [], outputs: [], wastes: [] }), {
      ...STAGE,
      consumesInput: false,
      producesOutput: false,
      producesWaste: false,
    });

    expect(fixture.nativeElement.querySelectorAll('[formArrayName]').length).toBe(0);
  });

  /** A posted run has moved stock: the form is disabled and there is no save bar. */
  it('renders a posted run read-only', () => {
    const fixture = renderRunPage(run({ runStatus: 'posted', postedAt: '2026-09-02T14:00:00' }));
    const form = (fixture.componentInstance as unknown as { form: any }).form;

    expect(form.disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('app-form-save-bar')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('factory.productionRuns.readOnly');
  });

  /**
   * The band WARNS; it never blocks. A drying temperature of 300 is a real
   * reading of a machine misbehaving, and refusing to record it loses the
   * diagnosis — so an out-of-band value must not stop the post.
   */
  it('lets an out-of-band reading through', () => {
    const fixture = renderRunPage(run({ measurements: { consistency: 9 } }));
    const page = fixture.componentInstance as unknown as {
      problems: () => unknown[];
      recordsNothing: () => boolean;
    };

    // `problems` is what the server REFUSES — an out-of-band reading is not one.
    expect(page.problems().length).toBe(0);
    expect(page.recordsNothing()).toBe(false);
  });
});
