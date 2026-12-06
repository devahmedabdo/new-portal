import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TemplateMasterParameterFormModal } from './template-master-parameter-form-modal';
import { TemplateMasterParametersPage } from './template-master-parameters-page';
import { TemplateParametersModal } from '../tests/template-parameters-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render<T>(component: Type<T>, dialogData?: unknown) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      // Rendered as somebody who may edit: the drag handles and row controls are gated on it.
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      ...(dialogData === undefined
        ? []
        : [
            { provide: DIALOG_DATA, useValue: dialogData },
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
    ] as never[],
  });
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return fixture;
}

/**
 * The portal's master-parameter screens render — the CLAUDE.md rule applied to
 * a page and two modals written together. A mistyped `formControlName`, a
 * component-level provider the store's `load` cannot reach, or a `[formControl]`
 * on something that is not an accessor all compile and then leave an empty
 * dialog; rendering is the only check that sees them.
 */
describe('the master parameter screens render', () => {
  it('renders the list page', () => {
    expect(render(TemplateMasterParametersPage)).toBeTruthy();
  });

  it('renders the form for a new parameter', () => {
    expect(render(TemplateMasterParameterFormModal, { value: 'new' })).toBeTruthy();
  });

  it('renders the form for an existing parameter, and seeds its intervals and rules', async () => {
    const fixture = render(TemplateMasterParameterFormModal, { value: '6a0000000000000000000001' });
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => /parameters\/6a0+1$/.test(req.url))) {
      request.flush({
        _id: '6a0000000000000000000001',
        name: 'Haemoglobin',
        code: 'HGB',
        unit: 'g/dL',
        valueType: 'numeric',
        inputType: 'number',
        options: [],
        references: [
          { profile: 'p1', normalFrom: 12, normalTo: 16 },
          { profile: 'p2', normalFrom: 13, normalTo: 17 },
        ],
        interpretation: [{ when: 'Reactive', flag: 'positive' }],
      });
    }
    for (const request of http.match((req) => req.url.includes('/usage'))) {
      request.flush({ parameter: { _id: 'x', code: 'HGB', name: '' }, tests: [], total: 0 });
    }

    await fixture.whenStable();
    fixture.detectChanges();

    // The arrays are what `patchValue` cannot grow — seeded from the loaded row.
    const form = (fixture.componentInstance as unknown as {
      references: { length: number };
      rules: { length: number };
    });
    expect(form.references.length).toBe(2);
    expect(form.rules.length).toBe(1);
  });

  it('loads a parameter’s default into the list it is picked from, and saves it as the list spells it', async () => {
    const fixture = render(TemplateMasterParameterFormModal, { value: '6a0000000000000000000002' });
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => /parameters\/6a0+2$/.test(req.url))) {
      request.flush({
        _id: '6a0000000000000000000002', name: 'Colour', code: 'U-COL', valueType: 'text', inputType: 'radio',
        options: ['Pale yellow', 'Yellow', 'Amber'], defaultValue: 'Yellow', references: [], interpretation: [],
      });
    }
    for (const request of http.match((req) => req.url.includes('/usage'))) {
      request.flush({ parameter: { _id: 'x', code: 'U-COL', name: '' }, tests: [], total: 0 });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-default-value]')?.tagName.toLowerCase()).toBe('sa-select');
    const modal = fixture.componentInstance as unknown as {
      form: { get(path: string): { value: unknown; setValue(value: unknown): void; markAsDirty(): void } | null };
      store: { save(): void };
    };
    expect(modal.form.get('defaultValue')?.value).toBe('Yellow');

    // Taken off the list above: the picker shows none, so none is saved.
    modal.form.get('options')?.setValue('Pale yellow\nAmber');
    modal.form.get('options')?.markAsDirty();
    modal.store.save();
    const patch = http.expectOne((req) => req.method === 'PATCH');
    expect(patch.request.body.defaultValue).toBe('');
  });

  // The owner, 2026-12-06 (in a laboratory, the same form): a list emptied and then
  // changed to text never saved — the hidden field kept its «required» — and a list
  // changed to text sent its old values on, which every importing laboratory then
  // demanded at entry.
  it('a list emptied and then changed to text saves, and sends no list', async () => {
    const fixture = render(TemplateMasterParameterFormModal, { value: '6a0000000000000000000003' });
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => /parameters\/6a0+3$/.test(req.url))) {
      request.flush({
        _id: '6a0000000000000000000003', name: 'Colour', code: 'U-COL', valueType: 'text', inputType: 'select',
        options: ['Yellow', 'Amber'], references: [], interpretation: [],
      });
    }
    for (const request of http.match((req) => req.url.includes('/usage'))) {
      request.flush({ parameter: { _id: 'x', code: 'U-COL', name: '' }, tests: [], total: 0 });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const modal = fixture.componentInstance as unknown as {
      form: { valid: boolean; get(path: string): { valid: boolean; setValue(value: unknown): void; markAsDirty(): void } | null };
      store: { save(): void };
    };
    modal.form.get('options')?.setValue('');
    fixture.detectChanges();
    expect(modal.form.get('options')?.valid).toBe(false);

    modal.form.get('inputType')?.setValue('text');
    modal.form.get('inputType')?.markAsDirty();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(modal.form.valid).toBe(true);

    modal.form.get('options')?.setValue('Yellow\nAmber');
    modal.store.save();
    const patch = http.expectOne((req) => req.method === 'PATCH');
    expect(patch.request.body).toMatchObject({ inputType: 'text', options: [] });
  });

  it('renders the per-test link modal', () => {
    expect(
      render(TemplateParametersModal, {
        testId: '6a0000000000000000000002',
        testName: 'CBC',
        testCode: 'CBC',
      }),
    ).toBeTruthy();
  });

  it(
    'reorders its parameters by drag, keeps a keyboard way to do it, and saves the whole new order',
    async () => {
      const fixture = render(TemplateParametersModal, {
        testId: '6a0000000000000000000002',
        testName: 'CBC',
        testCode: 'CBC',
      });
      const http = TestBed.inject(HttpTestingController);

      for (const request of http.match((req) => req.url.endsWith('/parameters'))) {
        request.flush([
          { _id: 'l1', parameter: 'p1', code: 'HGB', name: 'Haemoglobin', order: 0 },
          { _id: 'l2', parameter: 'p2', code: 'WBC', name: 'White cells', order: 1 },
        ]);
      }
      for (const request of http.match((req) => /tests\/6a0+2$/.test(req.url))) {
        request.flush({ _id: '6a0000000000000000000002', sections: [] });
      }
      await fixture.whenStable();
      fixture.detectChanges();

      const host = fixture.nativeElement as HTMLElement;
      // A handle per row, and the up/down buttons it replaced are gone.
      expect(host.querySelectorAll('[data-drag-handle]').length).toBe(2);
      expect(host.querySelectorAll('[cdkdroplist] sa-btn[icon="arrow-up"]').length).toBe(0);

      const modal = fixture.componentInstance as unknown as {
        drop(event: { previousIndex: number; currentIndex: number }): void;
      };
      modal.drop({ previousIndex: 1, currentIndex: 0 });

      const save = http.expectOne(
        (req) => req.method === 'PATCH' && req.url.endsWith('/parameters/order'),
      );
      expect(save.request.body).toEqual({ order: ['l2', 'l1'] });
    },
  );

  it('offers the laboratory form’s five switches per row, and saves one without resetting another', async () => {
    const fixture = render(TemplateParametersModal, {
      testId: '6a0000000000000000000002',
      testName: 'CBC',
      testCode: 'CBC',
    });
    const http = TestBed.inject(HttpTestingController);
    // HGB as an older admin API sends it (no switches); MCV kept off entry, its `required` kept.
    const rows = [
      { _id: 'l1', parameter: 'p1', code: 'HGB', name: 'Haemoglobin', order: 0, required: true, visible: true },
      {
        _id: 'l2', parameter: 'p2', code: 'MCV', name: 'MCV', order: 1, required: true, visible: true,
        showInEntry: false, printPrevious: true, showTrend: false,
      },
    ];
    for (const request of http.match((req) => req.url.endsWith('/parameters'))) request.flush(rows);
    for (const request of http.match((req) => /tests\/6a0+2$/.test(req.url))) {
      request.flush({ _id: '6a0000000000000000000002', sections: [] });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    for (const flag of ['data-show-in-entry', 'data-required', 'data-print-previous', 'data-show-trend']) {
      expect(host.querySelectorAll(`[${flag}]`).length).toBe(2);
    }
    const inputs = (flag: string) => [...host.querySelectorAll<HTMLInputElement>(`[${flag}] input`)];
    // Missing switches read as their defaults: shown at entry, no history, no trend.
    expect(inputs('data-show-in-entry').map((i) => i.checked)).toEqual([true, false]);
    expect(inputs('data-print-previous').map((i) => i.checked)).toEqual([false, true]);
    // Required cannot be demanded of a column nobody is shown.
    expect(inputs('data-required').map((i) => i.disabled)).toEqual([false, true]);

    const modal = fixture.componentInstance as unknown as {
      setFlag(column: unknown, field: string, value: boolean): void;
    };
    modal.setFlag(rows[1], 'showTrend', true);
    const save = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/parameters'));
    // `required` and `visible` always (the API replaces them) — MCV's KEPT `required`
    // survives — and only the switch that changed; the server keeps the other two.
    expect(save.request.body).toEqual({ parameter: 'p2', order: 1, required: true, visible: true, showTrend: true });
  });
});
