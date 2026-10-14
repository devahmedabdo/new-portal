import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CostComponentsPage } from './cost-components/cost-components-page';
import { MachinesPage } from './machines/machines-page';
import { ProductionLinesPage } from './production-lines/production-lines-page';
import { ProductionStagesPage } from './production-stages/production-stages-page';
import { QualityParametersPage } from './quality-parameters/quality-parameters-page';
import { RecipesPage } from './recipes/recipes-page';
import { WasteTypesPage } from './waste-types/waste-types-page';

/**
 * Does every list screen in this area actually render?
 *
 * The companion to `manufacturing-modals.smoke.spec.ts`, and it exists for the
 * same reason: a template that type-checks can still throw while rendering, and
 * when it does the user gets a blank page with nothing in it to report. A build
 * cannot see that; only rendering can.
 *
 * Shallow on purpose. The HTTP backend is the testing one, so no request
 * resolves and every table renders its loading or empty state — which is exactly
 * the path a user hits first, and the one where a bad binding shows up.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(page: Type<unknown>) {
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
    ],
  });

  const fixture = TestBed.createComponent(page);
  fixture.detectChanges();
  return fixture;
}

const PAGES: [string, Type<unknown>][] = [
  ['production lines', ProductionLinesPage],
  ['machines', MachinesPage],
  ['production stages', ProductionStagesPage],
  ['recipes', RecipesPage],
  ['waste types', WasteTypesPage],
  ['quality parameters', QualityParametersPage],
  ['cost components', CostComponentsPage],
];

describe('every manufacturing list screen renders', () => {
  for (const [label, page] of PAGES) {
    it(`${label}: renders without throwing`, () => {
      const fixture = render(page);
      expect(fixture.componentInstance, `${label}: no component`).toBeTruthy();
      expect(
        fixture.nativeElement.childElementCount,
        `${label}: rendered nothing`,
      ).toBeGreaterThan(0);
    });
  }
});
