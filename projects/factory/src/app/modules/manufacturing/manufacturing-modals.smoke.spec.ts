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
import { CostComponentFormModal } from './cost-components/cost-component-form-modal';
import { MachineFormModal } from './machines/machine-form-modal';
import { ProductionLineFormModal } from './production-lines/production-line-form-modal';
import { ProductionStageFormModal } from './production-stages/production-stage-form-modal';
import { QualityParameterFormModal } from './quality-parameters/quality-parameter-form-modal';
import { RecipeFormModal } from './recipes/recipe-form-modal';
import { WasteTypeFormModal } from './waste-types/waste-type-form-modal';

/**
 * Does every "add" modal in this area actually open?
 *
 * ## Why this exists
 *
 * All seven of these modals shipped with `formControlName="name.ar"` — a dotted
 * path, which `formControlName` does not accept; it takes ONE control name, and a
 * nested group needs its own `formGroupName`. Angular throws
 * `Cannot find control with name` **while rendering**, so the modal never
 * appeared: no form, no error text, nothing. Every screen in the section was
 * unusable.
 *
 * Nothing else caught it. The template compiles, `ng build` is clean, and a unit
 * test over pure helper functions never instantiates a component. The only check
 * that sees this class of bug is rendering the thing.
 *
 * So: construct each modal the way its Add button does, run change detection, and
 * fail on whatever the browser would otherwise have swallowed into the console.
 * All seven are covered rather than one representative, because a mistake made
 * while writing seven similar templates is usually made in all seven.
 *
 * These are deliberately shallow — they assert the form exists and is reachable,
 * not what it contains. The rules live in `manufacturing.spec.ts`.
 */

/** Keys render as themselves; this spec is about the form, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** `{ value: 'new' }` is exactly what every Add button passes. */
function openNew(modal: Type<unknown>) {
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
    ],
  });

  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

const MODALS: [string, Type<unknown>][] = [
  ['production line', ProductionLineFormModal],
  ['machine', MachineFormModal],
  ['production stage', ProductionStageFormModal],
  ['recipe', RecipeFormModal],
  ['waste type', WasteTypeFormModal],
  ['quality parameter', QualityParameterFormModal],
  ['cost component', CostComponentFormModal],
];

describe('every manufacturing "add" modal renders', () => {
  for (const [label, modal] of MODALS) {
    it(`${label}: opens without throwing, with a usable name group`, () => {
      const fixture = openNew(modal);
      const form = (fixture.componentInstance as any).form;

      expect(form, `${label}: no form`).toBeTruthy();

      // The control the dotted path could not reach. If `name` is not a group
      // with `ar`/`en` under it, the template cannot bind and the modal dies.
      expect(form.get('name.ar'), `${label}: name.ar missing`).toBeTruthy();
      expect(form.get('name.en'), `${label}: name.en missing`).toBeTruthy();

      // Rendered, not merely constructed: the throw happened during rendering.
      expect(
        fixture.nativeElement.querySelector('form'),
        `${label}: nothing rendered`,
      ).toBeTruthy();
    });
  }

  it('the recipe modal opens with one furnish line, so the panel is not blank', () => {
    const fixture = openNew(RecipeFormModal);
    expect((fixture.componentInstance as any).lines.length).toBe(1);
  });

  it('the stage modal opens with no measurements — they are added deliberately', () => {
    const fixture = openNew(ProductionStageFormModal);
    expect((fixture.componentInstance as any).measurements.length).toBe(0);
  });
});
