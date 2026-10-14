import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
} from '@angular/router';
import { PermissionsStore } from '@space/core-permissions';
import {
  provideTransloco,
  Translation,
  TranslocoLoader,
} from '@jsverse/transloco';
import { EMPTY, Observable, Subject, of, throwError } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ProductSpecsApi } from '../data-access/sales.api';
import { ProductSpecDetailsPage } from './product-spec-details-page';
import { ProductSpecFormModal } from './product-spec-form-modal';
import { ProductSpecsPage } from './product-specs-page';

/**
 * The split screens render, and the read-only rule they rest on holds.
 *
 * ## Why the rendering half exists
 *
 * The details page is built out of every construct that fails at RENDER time
 * while passing `ng build`: a `provideFormStore` whose `load` reads
 * `ActivatedRoute.paramMap`, a `formArrayName` grid, `sa-datepicker` bound
 * through `ngModel`, and a read-only branch that must show a RECORD rather than
 * a disabled form. `ng build` sees none of it.
 *
 * ## Why the read-only assertion is the one that matters
 *
 * An active specification is a document two companies signed and the server
 * refuses the PATCH. Offering a form there is offering a save that 422s — and
 * the change is a new VERSION, which is a different button entirely.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const GRANTS: Record<string, boolean> = {
  'erp_product_specs:view': true,
  'erp_product_specs:create': true,
  'erp_product_specs:update': true,
  'erp_product_specs:delete': true,
  'erp_product_specs:approve': true,
};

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
  ] as never[];
}

function render(page: Type<unknown>, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: providers(extra) });
  void TestBed.inject(PermissionsStore).set(GRANTS);
  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

const SPEC = (extra: Record<string, unknown> = {}) => ({
  _id: 'ps1',
  code: 'SPEC-00001',
  partnerId: 'p1',
  partner: { _id: 'p1', code: 'PRT-1', name: 'Carton Co' },
  itemId: 'i1',
  item: { _id: 'i1', code: 'ITM-1', name: { ar: 'ورق', en: 'Paper' } },
  version: 1,
  specStatus: 'draft',
  widths: [1000, 1200],
  lines: [
    {
      qualityParameterId: 'qp1',
      toleranceMode: 'symmetric',
      target: 120,
      tolerance: 5,
      unit: 'gsm',
      isCritical: true,
    },
  ],
  ...extra,
});

/**
 * ANSWERS ONLY FOR THE RIGHT ID.
 *
 * A stub returning the row whatever it was asked for would make the assertions
 * blind to the bug they exist to catch: a page reading a route SNAPSHOT, or the
 * wrong param, would still be handed the record and still render.
 */
const specApi = (row: { _id: string }) => ({
  get: (id: unknown): Observable<unknown> =>
    String(id) === row._id
      ? of(row)
      : throwError(() => new Error('asked for ' + String(id))),
  update: () => of(row),
  activate: () => of(row),
  newVersion: () => of({ ...row, _id: 'ps2' }),
  remove: () => of(null),
  enums: () =>
    of({ statuses: ['draft', 'active', 'archived'], toleranceModes: ['symmetric'] }),
});

function renderDetails(row: { _id: string }) {
  return render(ProductSpecDetailsPage, [
    {
      provide: ActivatedRoute,
      useValue: { paramMap: of(convertToParamMap({ id: row._id })) },
    },
    { provide: ProductSpecsApi, useValue: specApi(row) },
  ]);
}

describe('product specification screens render', () => {
  it('renders the specifications list', () => {
    expect(render(ProductSpecsPage)).toBeTruthy();
  });

  it('opens the create dialog', () => {
    expect(
      render(ProductSpecFormModal, [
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
      ]),
    ).toBeTruthy();
  });

  it('renders a DRAFT specification as an editable form', () => {
    const fixture = renderDetails(SPEC());
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
  });

  it('renders the tolerance lines as a form array on a draft', () => {
    // `[formArrayName]` on the wrong container throws while rendering, which
    // kills the page — and the panels are `fieldset`, so asserting on a `tbody`
    // would be an assertion that could never fail.
    const fixture = renderDetails(SPEC());
    expect(fixture.nativeElement.querySelector('[formArrayName]')).toBeTruthy();
  });

  it('renders an ACTIVE specification as a record, with no form', () => {
    // The server refuses the PATCH; the change is a new version.
    const fixture = renderDetails(
      SPEC({ specStatus: 'active', effectiveFrom: '2026-01-01' }),
    );
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });

  it('renders an ARCHIVED specification as a record too', () => {
    // Still answers for everything shipped inside its window — greyed, never
    // hidden, and never editable.
    const fixture = renderDetails(SPEC({ specStatus: 'archived' }));
    expect(fixture.nativeElement.querySelector('form')).toBeNull();
  });
});

/**
 * The bounds a mode needs, moved here with the line editor.
 *
 * A tolerance whose bounds are unfilled is a test that can never fail, which is
 * worse than no test because somebody will rely on it. The server refuses it;
 * these assert the screen names the missing FIELD before the save does.
 */
describe('the specification page shows only the bounds a mode uses', () => {
  it('asks for a target and a spread on `symmetric`', () => {
    const fixture = renderDetails(SPEC());
    const component = fixture.componentInstance as any;

    component.lines.at(0).patchValue({ toleranceMode: 'symmetric' });
    fixture.detectChanges();

    expect(component.uses(0, 'target')).toBe(true);
    expect(component.uses(0, 'tolerance')).toBe(true);
    expect(component.uses(0, 'minValue')).toBe(false);
    expect(component.uses(0, 'maxValue')).toBe(false);
  });

  it('asks for two ends on `range`, and one on `minimum`', () => {
    const fixture = renderDetails(SPEC());
    const component = fixture.componentInstance as any;

    component.lines.at(0).patchValue({ toleranceMode: 'range' });
    fixture.detectChanges();
    expect(component.uses(0, 'minValue')).toBe(true);
    expect(component.uses(0, 'maxValue')).toBe(true);
    expect(component.uses(0, 'target')).toBe(false);

    component.lines.at(0).patchValue({ toleranceMode: 'minimum' });
    fixture.detectChanges();
    expect(component.uses(0, 'minValue')).toBe(true);
    expect(component.uses(0, 'maxValue')).toBe(false);
  });

  it('flags a tolerance that can never fail', () => {
    const fixture = renderDetails(SPEC());
    const component = fixture.componentInstance as any;

    component.lines
      .at(0)
      .patchValue({ toleranceMode: 'symmetric', target: 120, tolerance: null });
    fixture.detectChanges();

    expect(component.missing(0)).toEqual(['tolerance']);
    expect(component.incomplete()).toBe(1);

    component.lines.at(0).patchValue({ tolerance: 5 });
    fixture.detectChanges();
    expect(component.missing(0)).toEqual([]);
    expect(component.incomplete()).toBe(0);
    // The UNIT comes through too — the fixture's line is in gsm, and the
    // preview is what the spec sheet prints, where a bare `120 ± 5` would be
    // ambiguous between grammage and thickness.
    expect(component.preview(0)).toBe('120 ± 5 gsm');
  });
});
