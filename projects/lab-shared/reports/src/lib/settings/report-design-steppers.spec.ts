import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { LetterheadDesigner } from '../letterhead/letterhead-designer';
import { LETTERHEAD_BOUNDS, letterheadGroup } from '../letterhead/letterhead-form';
import { ReportSettings } from './report-settings';
import { reportSettingsControls } from './report-settings-form';

class EchoLoader implements TranslocoLoader {
  getTranslation() {
    return of({} as Translation);
  }
}

function configure(): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'en', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
    ] as never[],
  });
}

/** Every number field on screen, as `sa-control` renders one. */
function numberFields(host: HTMLElement): HTMLElement[] {
  return Array.from(host.querySelectorAll('input[inputmode="decimal"]')).map(
    (input) => input.closest('.sa-control') as HTMLElement,
  );
}

/**
 * Every number in the report designer is NUDGED — a padding, a gap, a size, a
 * thickness is tried against the preview rather than known in advance — so each
 * of them carries its own up and down, and each stops at the bound the form and
 * the server stop at instead of offering a value the save would refuse.
 *
 * Asserted over whatever is on screen rather than field by field: the way this
 * regresses is a new setting added without one.
 */
describe('the report designer’s number fields', () => {
  describe('in the body, page and patient settings', () => {
    function render(section: 'body' | 'page' | 'patient'): HTMLElement {
      configure();
      const fb = TestBed.inject(NonNullableFormBuilder);
      const group = TestBed.runInInjectionContext(() => fb.group(reportSettingsControls(fb)));
      const fixture = TestBed.createComponent(ReportSettings);
      fixture.componentRef.setInput('group', group as FormGroup);
      fixture.componentRef.setInput('section', section);
      fixture.detectChanges();
      return fixture.nativeElement as HTMLElement;
    }

    it('steps every one of them', () => {
      for (const section of ['body', 'page', 'patient'] as const) {
        const fields = numberFields(render(section));
        expect(fields.length).toBeGreaterThan(0);
        for (const field of fields) expect(field.querySelector('[data-spinner]')).not.toBeNull();
      }
    });
  });

  describe('in the letterhead designer', () => {
    let host: HTMLElement;

    beforeEach(() => {
      configure();
      const fb = TestBed.inject(NonNullableFormBuilder);
      const group = TestBed.runInInjectionContext(() => letterheadGroup(fb));
      const fixture = TestBed.createComponent(LetterheadDesigner);
      fixture.componentRef.setInput('group', group);
      fixture.detectChanges();
      host = fixture.nativeElement as HTMLElement;
    });

    it('steps every one of them', () => {
      const fields = numberFields(host);
      expect(fields.length).toBeGreaterThan(0);
      for (const field of fields) expect(field.querySelector('[data-spinner]')).not.toBeNull();
    });

    it('stops each of the block’s numbers where the server does', () => {
      const inputs = Array.from(host.querySelectorAll<HTMLInputElement>('input[inputmode="decimal"]'));
      const bounded = inputs.filter((input) => input.getAttribute('min') !== null);
      expect(bounded.length).toBeGreaterThan(0);

      // Every bound on screen is one of the table's — no hand-typed second copy.
      const known = Object.values(LETTERHEAD_BOUNDS).map((bound) => `${bound.min}:${bound.max}`);
      for (const input of bounded) {
        expect(known).toContain(`${input.getAttribute('min')}:${input.getAttribute('max')}`);
      }
    });
  });
});
