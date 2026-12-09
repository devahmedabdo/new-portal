import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { LabParameterFormModal } from './parameters/lab-parameter-form-modal';
import { TestFormModal } from './tests/test-form-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/**
 * Both catalogue modals render, new and existing, with no request answered.
 *
 * The CLAUDE.md rule, applied to the two screens this work rewrote: a template
 * with a dotted `formControlName`, a mistyped `@case`, or a `[formControl]` on
 * a component that does not implement the accessor compiles, passes the build,
 * and then throws the moment the modal opens — leaving an empty dialog.
 * Rendering it is the only check that sees that.
 */
function render<T>(component: Type<T>, value: string) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: DIALOG_DATA, useValue: { value } },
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
    ] as never[],
  });
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  return fixture;
}

type NewTestModal = {
  form: { get(path: string): { setValue(value: unknown, options?: object): void } | null };
  store: { save(): void };
  newSection: { setValue(value: string): void };
  sections: () => { _id: string; name: string }[];
  addSection(): void;
  quickCreate(): void;
  parameters: { at(index: number): { get(path: string): { setValue(value: unknown): void } | null } };
};

/** A new test is created with its sections and each parameter under one, in one save. */
describe('sections on a new test', () => {
  function newTest() {
    const fixture = render(TestFormModal, 'new');
    const modal = fixture.componentInstance as unknown as NewTestModal;
    // Model only: writing the category picker's view would send it looking for a list.
    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.get('name')?.setValue('Urine Analysis');
    modal.form.get('code')?.setValue('URINE');
    return { fixture, modal };
  }

  it('sends the sections with the create, and each parameter under the section it was placed in', () => {
    const { fixture, modal } = newTest();
    modal.newSection.setValue('Chemical examination');
    modal.addSection();
    modal.quickCreate();
    fixture.detectChanges();

    const [section] = modal.sections();
    expect(section.name).toBe('Chemical examination');
    // The editor and the row's picker both render once there is a section.
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-test-sections]')?.textContent).toContain('Chemical examination');

    modal.parameters.at(0).get('section')?.setValue(section._id);
    modal.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/test-definitions'),
    );
    const body = request.request.body as { sections: unknown; parameters: Record<string, unknown>[] };
    expect(body.sections).toEqual([{ _id: section._id, name: 'Chemical examination' }]);
    // `UA`, derived from the NAME. The test's own code is generated here
    // (`TD-00001`), which is exactly what must not end up naming a reading.
    expect(body.parameters[0]).toMatchObject({ code: 'UA', section: section._id });
  });

  it('offers "pictures with the result", off unless switched on, and sends it either way', () => {
    const { fixture, modal } = newTest();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-test-accepts-images] sa-selection')).not.toBeNull();

    modal.store.save();
    const http = TestBed.inject(HttpTestingController);
    const off = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(off.request.body.acceptsImages).toBe(false);

    // A urine analysis: its results take a sediment picture.
    const urine = newTest();
    urine.modal.form.get('acceptsImages')?.setValue(true);
    urine.modal.store.save();
    const on = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(on.request.body.acceptsImages).toBe(true);
  });

  it('offers "culture and sensitivity", off unless switched on, and sends it either way', () => {
    const { fixture, modal } = newTest();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-test-is-culture] sa-selection')).not.toBeNull();
    modal.store.save();
    const off = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(off.request.body.isCulture).toBe(false);

    const urine = newTest();
    urine.modal.form.get('isCulture')?.setValue(true);
    urine.modal.store.save();
    const on = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(on.request.body.isCulture).toBe(true);
  });

  it('offers "a page of its own" — and sends nothing until it is touched, so the platform can still fill it in', () => {
    const { fixture, modal } = newTest();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-test-full-page] sa-selection')).not.toBeNull();
    modal.store.save();
    const untouched = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect('fullPage' in untouched.request.body).toBe(false);

    // A blood count: on a page of its own…
    const cbc = newTest();
    cbc.modal.form.get('fullPage')?.setValue(true);
    cbc.modal.store.save();
    const on = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(on.request.body.fullPage).toBe(true);

    // …and switched off again, a "no" the laboratory decided — sent as one.
    const no = newTest();
    no.modal.form.get('fullPage')?.setValue(false);
    no.modal.store.save();
    const off = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(off.request.body.fullPage).toBe(false);
  });

  it('keeps the description, the method and the default note together on “Additional information”, and sends the description', () => {
    const { fixture, modal } = newTest();
    const host = fixture.nativeElement as HTMLElement;
    const paneOf = (selector: string) => host.querySelector(selector)?.closest('[item]') ?? null;
    const info = paneOf('[data-test-more-info]');
    expect(info).not.toBeNull();
    for (const field of ['[data-test-description-ar]', '[data-test-description-en]', '[formGroupName="method"]', '[formControlName="reportComment"]']) {
      expect(paneOf(field)).toBe(info);
    }
    expect(info).not.toBe(paneOf('[formControlName="name"]'));

    modal.form.get('description.ar')?.setValue('  متوسط السكر في آخر ثلاثة أشهر ');
    modal.store.save();
    const post = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(post.request.body.description).toEqual({ ar: 'متوسط السكر في آخر ثلاثة أشهر', en: '' });
  });

  it('refuses a second section with the same name before anything is sent', () => {
    const { modal } = newTest();
    modal.newSection.setValue('Chemical examination');
    modal.addSection();
    modal.newSection.setValue(' chemical EXAMINATION ');
    modal.addSection();
    expect(modal.sections()).toHaveLength(1);
  });
});

describe('the catalogue modals render', () => {
  for (const [name, component] of [
    ['test form', TestFormModal],
    ['parameter form', LabParameterFormModal],
  ] as const) {
    it(`renders the ${name} for a new record`, () => {
      expect(render(component as Type<unknown>, 'new')).toBeTruthy();
    });

    it(`renders the ${name} for an existing record`, () => {
      expect(render(component as Type<unknown>, '6a0000000000000000000001')).toBeTruthy();
    });
  }

  it('asks a "text with suggestions" parameter for its suggestions, as it asks a pick-list', () => {
    const fixture = render(LabParameterFormModal, 'new');
    const form = (fixture.componentInstance as unknown as { form: { get(path: string): { setValue(value: unknown): void } | null } }).form;
    form.get('inputType')?.setValue('combo');
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[formcontrolname="options"]')).not.toBeNull();
  });

  /*
   * The owner, 2026-12-06: a pick-list emptied, then changed to text, would not
   * save — the hidden list field kept the «required» it had, so the form stayed
   * invalid with nothing on screen to fix. And a list changed to text sent its
   * old values on, which result entry then demanded.
   */
  it('a list emptied and then changed to text saves, and sends no list', async () => {
    const fixture = render(LabParameterFormModal, 'new');
    const modal = fixture.componentInstance as unknown as {
      form: { valid: boolean; get(path: string): { setValue(value: unknown): void; valid: boolean } | null };
      store: { save(): void };
    };
    const { form } = modal;
    form.get('name')?.setValue('Colour');
    form.get('code')?.setValue('COL');
    form.get('valueType')?.setValue('text');
    form.get('inputType')?.setValue('select');
    form.get('options')?.setValue('Yellow\nAmber');
    fixture.detectChanges();
    form.get('options')?.setValue('');
    fixture.detectChanges();
    expect(form.get('options')?.valid).toBe(false);

    form.get('inputType')?.setValue('text');
    fixture.detectChanges();
    await fixture.whenStable();
    expect(form.get('options')?.valid).toBe(true);
    expect(form.valid).toBe(true);

    // Changed back to a list and then to text again, its values typed in between.
    form.get('inputType')?.setValue('select');
    fixture.detectChanges();
    form.get('options')?.setValue('Yellow\nAmber');
    form.get('inputType')?.setValue('text');
    fixture.detectChanges();
    await fixture.whenStable();
    modal.store.save();
    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/lab-parameters'),
    );
    expect(request.request.body).toMatchObject({ inputType: 'text', options: [] });
  });

  it('offers the default the way the result is entered — from the list, with suggestions, or none when calculated', () => {
    const fixture = render(LabParameterFormModal, 'new');
    const form = (fixture.componentInstance as unknown as { form: { get(path: string): { setValue(value: unknown): void } | null } }).form;
    const host = fixture.nativeElement as HTMLElement;
    const field = () => host.querySelector('[data-default-value]');

    form.get('inputType')?.setValue('radio');
    form.get('options')?.setValue('Pale yellow\nYellow\n\nAmber');
    fixture.detectChanges();
    expect(field()?.tagName.toLowerCase()).toBe('sa-select');
    // Picked from the lines above (the picker draws them only once opened).
    expect((fixture.componentInstance as unknown as { optionList(): string[] }).optionList()).toEqual(['Pale yellow', 'Yellow', 'Amber']);

    form.get('inputType')?.setValue('combo');
    fixture.detectChanges();
    expect(field()?.tagName.toLowerCase()).toBe('sa-combobox');

    form.get('calculation.formula')?.setValue('HCT / RBC * 10');
    fixture.detectChanges();
    expect(field()).toBeNull();
  });
});

/**
 * Order is DRAGGED in the parameters tab — the sections the report groups by,
 * and the parameters themselves.
 *
 * The arrow buttons that used to do it are gone, so the handle has to carry the
 * keyboard: a drag is the only thing a mouse can do, and it must not become the
 * only thing anyone can do. Both lists move by the same rule, whether the move
 * came from a drop of any distance or from one press of an arrow key.
 */
type OrderedModal = NewTestModal & {
  dropSection(event: { previousIndex: number; currentIndex: number }): void;
  dropParameter(event: { previousIndex: number; currentIndex: number }): void;
  moveSectionByKey(index: number, delta: -1 | 1, event: Event): void;
};

describe('ordering in the parameters tab', () => {
  function withSections(names: string[]) {
    const fixture = render(TestFormModal, 'new');
    const modal = fixture.componentInstance as unknown as OrderedModal;
    for (const name of names) {
      modal.newSection.setValue(name);
      modal.addSection();
    }
    fixture.detectChanges();
    return { fixture, modal, host: fixture.nativeElement as HTMLElement };
  }

  it('makes each list a drop list with a handle on every row', () => {
    const { host } = withSections(['Physical', 'Chemical']);

    expect(host.querySelector('[data-section-list]')).not.toBeNull();
    expect(host.querySelectorAll('[data-section-handle]')).toHaveLength(2);
    expect(host.querySelector('[data-parameter-list]')).not.toBeNull();
    // And the arrows it replaces are gone from both.
    expect(host.querySelector('[data-section-list] sa-btn[icon="arrow-up"]')).toBeNull();
  });

  it('drops a section wherever it was dragged, not one place at a time', () => {
    const { fixture, modal } = withSections(['Physical', 'Chemical', 'Microscopic']);

    modal.dropSection({ previousIndex: 2, currentIndex: 0 });
    fixture.detectChanges();
    expect(modal.sections().map((section) => section.name)).toEqual([
      'Microscopic',
      'Physical',
      'Chemical',
    ]);
  });

  it('leaves the order alone when a section is dropped back where it was', () => {
    const { modal } = withSections(['Physical', 'Chemical']);

    modal.dropSection({ previousIndex: 1, currentIndex: 1 });
    expect(modal.sections().map((section) => section.name)).toEqual(['Physical', 'Chemical']);
  });

  it('still moves one place on an arrow key, and swallows the key so the modal stays put', () => {
    const { modal } = withSections(['Physical', 'Chemical']);
    const event = new KeyboardEvent('keydown', { key: 'ArrowUp', cancelable: true });

    modal.moveSectionByKey(1, -1, event);
    expect(event.defaultPrevented).toBe(true);
    expect(modal.sections().map((section) => section.name)).toEqual(['Chemical', 'Physical']);
  });

  it('renames a section on a row aligned to its field, with cancel before save', () => {
    const { fixture, modal, host } = withSections(['Physical']);
    const editor = modal as unknown as { startRename(section: { _id: string; name: string }): void };
    editor.startRename(modal.sections()[0]);
    fixture.detectChanges();

    // The row holds a LABELLED field beside its buttons: centred, they sit
    // halfway up the label.
    const row = host.querySelector('[data-section-list] > div')!;
    expect(row.className).toContain('items-end');
    expect(row.className).not.toContain('items-center');

    // The button that commits comes last, after the one that backs out.
    const buttons = Array.from(row.querySelectorAll('sa-btn')).map((button) => button.textContent!.trim());
    expect(buttons).toEqual(['common.cancel', 'common.save']);
  });

  it('drags a parameter to a new place', () => {
    const { fixture, modal } = withSections([]);
    const rows = modal as unknown as { parameters: { length: number; at(i: number): { value: unknown } } };
    modal.form.get('code')?.setValue('URINE');
    modal.form.get('name')?.setValue('Urine Analysis');
    modal.quickCreate();
    modal.form.get('code')?.setValue('BLOOD');
    modal.form.get('name')?.setValue('Blood Film');
    modal.quickCreate();
    fixture.detectChanges();

    // Both coded after their names — `Urine Analysis` and `Blood Film`.
    const codeAt = (index: number) => (rows.parameters.at(index).value as { code: string }).code;
    expect([codeAt(0), codeAt(1)]).toEqual(['UA', 'BF']);

    modal.dropParameter({ previousIndex: 1, currentIndex: 0 });
    fixture.detectChanges();
    expect([codeAt(0), codeAt(1)]).toEqual(['BF', 'UA']);
  });
});

/**
 * The parameter picker inside an interpretation rule.
 *
 * The rules and the parameters arrive on TWO requests: the rules with the test
 * itself, into a signal, and the parameters on a call of their own that fills a
 * FormArray and notifies nothing. The list of codes a condition may name is
 * read from that array, so whichever request lands last decides whether the
 * picker has anything in it at all — and a rule that names HGB showed an empty
 * picker over a form that held the right value.
 */
describe('the codes an interpretation rule can name', () => {
  const TEST = {
    _id: '6a0000000000000000000001',
    name: { ar: 'صورة دم', en: 'Complete Blood Count' },
    code: 'CBC',
    category: '6a0000000000000000000009',
    sampleType: 'blood',
    interpretations: [
      { title: 'Anaemia', match: 'all', order: 0, conditions: [{ code: 'HGB', state: 'low' }] },
    ],
  };
  const COLUMNS = [
    { _id: 'p1', parameter: 'm1', name: 'Haemoglobin', code: 'HGB', unit: 'g/dL', order: 0, required: true, visible: true },
    { _id: 'p2', parameter: 'm2', name: 'White cells', code: 'WBC', unit: '10^3/uL', order: 1, required: true, visible: true },
  ];

  /** The test answers first, its parameters second — the order a modal opens in. */
  async function open() {
    const fixture = render(TestFormModal, TEST._id);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith(`/test-definitions/${TEST._id}`))) {
      request.flush(TEST);
    }
    await fixture.whenStable();
    fixture.detectChanges();
    for (const request of http.match((req) => req.url.includes('/parameters'))) {
      request.flush({ parameters: COLUMNS });
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture;
  }

  it('names the parameter a saved rule was written with', async () => {
    const fixture = await open();
    const host = fixture.nativeElement as HTMLElement;

    // What the technician sees: the picker's trigger, which reads the label of
    // whichever option matches the control. The options themselves only exist
    // inside the overlay, so they are not what to look at.
    const picker = host.querySelector('[data-interpretation-condition] sa-select')!;
    expect(picker.textContent).toContain('HGB');

    // The rule still holds what it was saved with, and the codes offered are
    // the analysis's own.
    const modal = fixture.componentInstance as unknown as {
      interpretations: { at(index: number): { get(path: string): { value: unknown } | null } };
      interpretationCodes: () => { code: string }[];
    };
    expect(modal.interpretations.at(0).get('conditions.0.code')?.value).toBe('HGB');
    expect(modal.interpretationCodes().map((option) => option.code)).toEqual(['HGB', 'WBC']);
  });
});

/**
 * The test's ready-made comments (2026-12-09): result entry offers them beside
 * the note. Held outside the form, like the rules — so a save from a test that
 * never loaded them must not clear them, and loading them is not an edit.
 */
describe('the ready-made comments on a test', () => {
  const TEST = {
    _id: '6a0000000000000000000002',
    name: { ar: 'سرعة الترسيب', en: 'ESR' },
    code: 'ESR',
    category: '6a0000000000000000000009',
    sampleType: 'blood',
    presetComments: ['Repeat after a week', 'Hemolysed sample'],
  };
  type Modal = {
    form: { dirty: boolean; get(path: string): { setValue(value: unknown, options?: object): void } | null };
    store: { save(): void };
    presetComments: { length: number; at(index: number): { setValue(value: string): void; value: string } };
    addPresetComment(): void;
    removePresetComment(index: number): void;
  };

  async function open() {
    const fixture = render(TestFormModal, TEST._id);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith(`/test-definitions/${TEST._id}`))) request.flush(TEST);
    await fixture.whenStable();
    fixture.detectChanges();
    for (const request of http.match((req) => req.url.includes('/parameters'))) request.flush({ parameters: [] });
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, modal: fixture.componentInstance as unknown as Modal, http };
  }

  it('shows the saved ones, one box each, without making the form an unsaved change', async () => {
    const { fixture, modal } = await open();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-test-preset-comment]').length).toBe(2);
    expect(modal.presetComments.at(1).value).toBe('Hemolysed sample');
    expect(modal.form.dirty).toBe(false);
  });

  it('sends them as edited — a blank box dropped, the rest trimmed and in order', async () => {
    const { fixture, modal, http } = await open();
    modal.removePresetComment(0);
    modal.addPresetComment();
    modal.addPresetComment();
    modal.presetComments.at(1).setValue('  Fasting 12 h ');
    fixture.detectChanges();
    expect(modal.form.dirty).toBe(true);

    modal.store.save();
    const put = http.expectOne((req) => req.method !== 'GET' && req.url.endsWith(`/test-definitions/${TEST._id}`));
    expect(put.request.body.presetComments).toEqual(['Hemolysed sample', 'Fasting 12 h']);
  });

  it('a new test with none typed sends none', () => {
    const fixture = render(TestFormModal, 'new');
    const modal = fixture.componentInstance as unknown as Modal;
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-test-preset-comments]')).not.toBeNull();
    modal.form.get('category')?.setValue('6a0000000000000000000009', { emitModelToViewChange: false });
    modal.form.get('name')?.setValue('ESR');
    modal.form.get('code')?.setValue('ESR');
    modal.store.save();
    const post = TestBed.inject(HttpTestingController).expectOne((req) => req.method === 'POST' && req.url.endsWith('/test-definitions'));
    expect(post.request.body.presetComments ?? []).toEqual([]);
  });
});
