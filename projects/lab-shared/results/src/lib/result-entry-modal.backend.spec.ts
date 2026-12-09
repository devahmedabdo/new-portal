import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, Observable, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { RESULT_ENTRY_BACKEND, ResultEntryBackend } from './result-entry-backend';
import { ResultEntryModal } from './result-entry-modal';
import { ResultSheet } from './result-entry.models';

/**
 * The form offers what its backend has, and nothing else.
 *
 * The lab app's backend has everything — a save, the patient's history,
 * pictures, a report to print. The portal's trial has only the sheet: the form
 * must still preview every reading and formula, and must offer no Save, no
 * history, no pictures and no print button — each of which would be a button
 * leading nowhere. The lab app's own smoke spec
 * (`projects/lab/.../result-entry-modal.smoke.spec.ts`) covers the full form.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function col(id: string, code: string, order: number, extra: Record<string, unknown> = {}) {
  return {
    _id: id, code, name: code, unit: '', valueType: 'numeric', inputType: 'number', options: [],
    references: [], interpretation: [], order, required: false, visible: true, isCalculated: false,
    interval: null, ...extra,
  };
}

const SHEET = {
  visitItem: 'test-1',
  context: { gender: 'female', ageDays: 10958, pregnant: false },
  parameters: [
    col('hct', 'HCT', 0, { unit: '%' }),
    col('rbc', 'RBC', 1),
    col('mcv', 'MCV', 2, { isCalculated: true,
      calculation: { formula: '(HCT / RBC) * 10', dependsOn: ['HCT', 'RBC'], precision: 1 } }),
    col('hgb', 'HGB', 3, { interval: { source: 'profile', normalFrom: 12, normalTo: 15.5,
      profileName: { ar: 'أنثى بالغة', en: 'Adult female' } } }),
  ],
  // A sediment: a laboratory's form would offer pictures — a trial's cannot keep any.
  acceptsImages: true,
} as unknown as ResultSheet;

function render(backend: ResultEntryBackend, item: Record<string, unknown> = { _id: 'test-1', test: { name: 'CBC' } }) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      { provide: RESULT_ENTRY_BACKEND, useValue: backend },
      { provide: DIALOG_DATA, useValue: { item } },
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
  const fixture = TestBed.createComponent(ResultEntryModal);
  fixture.detectChanges();
  return fixture;
}

async function settle(fixture: ReturnType<typeof render>) {
  await fixture.whenStable();
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const trial: ResultEntryBackend = {
  sheet: () => of(SHEET),
  microbiologyLists: () => of({ organisms: [], antibiotics: [], panels: [] }),
};

describe('the result entry form over a trial backend (the portal’s sample patient)', () => {
  it('says it is a trial, and offers no save, no history, no pictures, no print', async () => {
    const host = await settle(render(trial));

    expect(host.querySelector('[data-entry-trial]')!.textContent).toContain('lis.results.trial.hint');
    expect(host.querySelector('[data-entry-save]')).toBeNull();
    expect(host.querySelector('[data-toggle-previous]')).toBeNull();
    expect(host.querySelector('[data-print-previous]')).toBeNull();
    expect(host.querySelector('[data-result-images]')).toBeNull();
    // Closing is all there is to do.
    expect(host.textContent).toContain('lis.results.trial.close');
    expect(host.textContent).not.toContain('common.save');
  });

  it('still previews: the calculated column fills in, the interval and its population show', async () => {
    const fixture = render(trial);
    const host = await settle(fixture);
    for (const code of ['HCT', 'RBC', 'MCV', 'HGB']) expect(host.textContent).toContain(code);

    const form = fixture.componentInstance as unknown as {
      setValue(column: unknown, value: string): void;
      valueOf(column: unknown): string;
      fieldTooltip(column: unknown): string;
    };
    form.setValue(SHEET.parameters[0], '42');
    form.setValue(SHEET.parameters[1], '4.5');
    expect(form.valueOf(SHEET.parameters[2])).toBe('93.3');
    expect(form.fieldTooltip(SHEET.parameters[3])).toContain('12 – 15.5');
  });
});

describe('the result entry form over a full backend (the lab app)', () => {
  it('offers the save, the history and the pictures — and print only when allowed', async () => {
    const allowed = signal(false);
    const full: ResultEntryBackend = {
      ...trial,
      enter: () => EMPTY as Observable<never>,
      previous: () => of([]),
      images: { bytes: () => EMPTY, add: () => EMPTY, remove: () => EMPTY },
      printWithPrevious: { allowed: () => allowed(), open: () => undefined },
    };
    const fixture = render(full);
    let host = await settle(fixture);

    expect(host.querySelector('[data-entry-trial]')).toBeNull();
    expect(host.querySelector('[data-entry-save]')).not.toBeNull();
    expect(host.querySelector('[data-toggle-previous]')).not.toBeNull();
    expect(host.querySelector('[data-result-images]')).not.toBeNull();
    expect(host.querySelector('[data-print-previous]')).toBeNull();

    allowed.set(true);
    host = await settle(fixture);
    expect(host.querySelector('[data-print-previous]')).not.toBeNull();
  });
});

describe('how wide a field sits', () => {
  /** The classes each field of a sheet of these columns renders with. */
  async function widths(parameters: unknown[], sections?: unknown[]) {
    const sheet = { ...SHEET, parameters, sections } as unknown as ResultSheet;
    const host = await settle(render({ ...trial, sheet: () => of(sheet) }));
    return [...host.querySelectorAll('[data-result-field]')].map((field) =>
      ['col-span-full', 'xl:col-span-3', 'xl:col-span-2'].filter((name) => field.classList.contains(name)).join(' '),
    );
  }

  it('one field takes the row, two take half each, three or more a third', async () => {
    expect(await widths([col('a', 'TSH', 0)])).toEqual(['col-span-full']);
    expect(await widths([col('a', 'FT3', 0), col('b', 'FT4', 1)])).toEqual(['xl:col-span-3', 'xl:col-span-3']);
    expect(await widths([col('a', 'A', 0), col('b', 'B', 1), col('c', 'C', 2), col('d', 'D', 3)])).toEqual(
      Array(4).fill('xl:col-span-2'),
    );
  });

  it('counts per section, and a paragraph takes the row whatever the count', async () => {
    const sections = [{ _id: 's1', name: 'Microscopic', order: 0 }];
    expect(
      await widths(
        [
          col('a', 'A', 0),
          col('b', 'B', 1),
          col('c', 'C', 2, { section: 's1' }),
          col('n', 'NOTE', 3, { section: 's1', valueType: 'text', inputType: 'textarea' }),
        ],
        sections,
      ),
    ).toEqual(['xl:col-span-3', 'xl:col-span-3', 'col-span-full', 'col-span-full']);
  });
});

/**
 * The pictures are the SHEET's, read when the form opens (2026-12-05). The
 * visit's row never carried them — `GET /visits/:id/items` selects no `images`
 * — so a picture added and the form closed came back missing, and nothing in
 * the form could remove it.
 */
describe('the pictures on a result that already exists', () => {
  const picture = { _id: 'img-1', name: 'sediment.jpg', mimeType: 'image/jpeg', size: 1200, caption: 'x40', order: 0 };
  // As the visit's row has it: the result, with no `images`.
  const amended = { _id: 'test-1', test: { name: 'Urine' }, result: { _id: 'res-1', status: 'entered', items: [] } };

  it('lists what the sheet says is attached, and removes it', async () => {
    const removed: string[] = [];
    const backend: ResultEntryBackend = {
      ...trial,
      sheet: () => of({ ...SHEET, images: [picture] } as unknown as ResultSheet),
      enter: () => EMPTY as Observable<never>,
      previous: () => of([]),
      images: {
        bytes: () => EMPTY,
        add: () => EMPTY,
        remove: (resultId, imageId) => {
          removed.push(`${resultId}/${imageId}`);
          return of({ _id: 'res-1', images: [] }) as never;
        },
      },
    };
    const fixture = render(backend, amended);
    let host = await settle(fixture);

    const rows = host.querySelectorAll('[data-result-images] li');
    expect(rows.length).toBe(1);
    expect(rows[0].textContent).toContain('x40');

    (fixture.componentInstance as unknown as { removeImage(id: string): void }).removeImage('img-1');
    host = await settle(fixture);
    expect(removed).toEqual(['res-1/img-1']);
    expect(host.querySelectorAll('[data-result-images] li').length).toBe(0);
  });

  it('an older API sends no `images`: the row’s copy stands, as before', async () => {
    const backend: ResultEntryBackend = {
      ...trial,
      enter: () => EMPTY as Observable<never>,
      previous: () => of([]),
      images: { bytes: () => EMPTY, add: () => EMPTY, remove: () => EMPTY },
    };
    const host = await settle(render(backend, { ...amended, result: { ...amended.result, images: [picture] } }));
    expect(host.querySelectorAll('[data-result-images] li').length).toBe(1);
  });
});

// The owner, 2026-12-08: realLab's ready-made comments, offered per test beside the note.
describe('the test’s ready-made comments', () => {
  const notesOf = (fixture: ReturnType<typeof render>) =>
    (fixture.componentInstance as unknown as { notes(): string }).notes();

  it('are offered under the note box, and a tap adds one on a line of its own — once', async () => {
    const sheet = { ...SHEET, reportComment: 'Fasting 12 h', presetComments: ['Repeat after a week', '  ', 'Hemolysed sample'] };
    const fixture = render({ ...trial, sheet: () => of(sheet as unknown as ResultSheet) });
    const host = await settle(fixture);
    const offered = [...host.querySelectorAll<HTMLButtonElement>('[data-preset-comment]')];
    // A blank phrase offers nothing to add.
    expect(offered.map((button) => button.textContent!.trim())).toEqual(['Repeat after a week', 'Hemolysed sample']);

    offered[1].click();
    expect(notesOf(fixture)).toBe('Fasting 12 h\nHemolysed sample');
    offered[1].click();
    expect(notesOf(fixture)).toBe('Fasting 12 h\nHemolysed sample');
    offered[0].click();
    expect(notesOf(fixture)).toBe('Fasting 12 h\nHemolysed sample\nRepeat after a week');
  });

  it('an empty note takes the phrase alone; a test with none (or an older API) offers nothing', async () => {
    const fixture = render({ ...trial, sheet: () => of({ ...SHEET, presetComments: ['Repeat after a week'] } as unknown as ResultSheet) });
    const host = await settle(fixture);
    host.querySelector<HTMLButtonElement>('[data-preset-comment]')!.click();
    expect(notesOf(fixture)).toBe('Repeat after a week');

    const none = await settle(render(trial));
    expect(none.querySelector('[data-preset-comments]')).toBeNull();
  });
});

// The owner, 2026-12-06: «لما اكون فاتح النتيجه وكله تمام وادوس انتر يحفظ».
describe('Enter saves, as Save does', () => {
  function withSave() {
    const sent: unknown[] = [];
    const backend: ResultEntryBackend = {
      ...trial,
      enter: (_id, payload) => {
        sent.push(payload);
        return EMPTY as Observable<never>;
      },
    };
    return { backend, sent };
  }

  function press(target: Element, init: KeyboardEventInit = {}): KeyboardEvent {
    const event = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, ...init });
    target.dispatchEvent(event);
    return event;
  }

  async function opened(backend: ResultEntryBackend) {
    const fixture = render(backend);
    const host = await settle(fixture);
    const form = fixture.componentInstance as unknown as { setValue(column: unknown, value: string): void };
    return { fixture, host, form };
  }

  it('in a value field, once something is typed', async () => {
    const { backend, sent } = withSave();
    const { host, form } = await opened(backend);
    form.setValue(SHEET.parameters[0], '42');

    const event = press(host.querySelector('[data-result-field] input')!);
    expect(event.defaultPrevented).toBe(true);
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ items: [{ parameterId: 'hct', value: '42' }] });
  });

  it('does nothing while Save would not press — nothing typed yet', async () => {
    const { backend, sent } = withSave();
    const { host } = await opened(backend);
    press(host.querySelector('[data-result-field] input')!);
    expect(sent).toHaveLength(0);
  });

  it('keeps Enter a new line in the notes, where Ctrl+Enter saves', async () => {
    const { backend, sent } = withSave();
    const { host, form } = await opened(backend);
    form.setValue(SHEET.parameters[0], '42');
    const notes = [...host.querySelectorAll('textarea')].at(-1)!;

    expect(press(notes).defaultPrevented).toBe(false);
    expect(sent).toHaveLength(0);
    press(notes, { ctrlKey: true });
    expect(sent).toHaveLength(1);
  });

  it('leaves a focused button, and a key a field already took, alone', async () => {
    const { backend, sent } = withSave();
    const { host, form } = await opened(backend);
    form.setValue(SHEET.parameters[0], '42');

    press(host.querySelector('button')!);
    const field = host.querySelector('[data-result-field] input')!;
    field.addEventListener('keydown', (event) => event.preventDefault(), { once: true });
    press(field);
    expect(sent).toHaveLength(0);
  });
});
