import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ResultEntryModal } from '@lab-shared/results';

import { provideLabResultEntry } from './data-access/lab-result-entry';

/** Keys back as themselves — the render is what is under test, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ITEM = {
  _id: 'item1',
  test: { _id: 'cbc', name: 'CBC' },
  result: null,
};

/**
 * One column of each input type, plus a calculated one — the sheet a real CBC
 * with a urine dipstick attached would produce. A template that mistypes one
 * `@case` compiles and passes every other check; rendering it is the only thing
 * that finds out.
 */
const SHEET = {
  visitItem: 'item1',
  context: { gender: 'female', ageDays: 10600, pregnant: false },
  parameters: [
    col('hgb', 'HGB', 0, { unit: 'g/dL', decimals: 1, required: true,
      interval: { source: 'profile', normalFrom: 12, normalTo: 15, criticalLow: 7,
        profileName: { ar: 'أنثى بالغة', en: 'Adult female' } } }),
    col('hct', 'HCT', 1, { unit: '%' }),
    col('rbc', 'RBC', 2, { unit: '10^6/µL' }),
    col('mcv', 'MCV', 3, { unit: 'fL', isCalculated: true,
      calculation: { formula: '(HCT / RBC) * 10', dependsOn: ['HCT', 'RBC'], precision: 1 } }),
    col('glu', 'GLU-U', 4, { valueType: 'text', inputType: 'select', options: ['Nil', 'Trace', '+'] }),
    col('hbs', 'HBSAG', 5, { valueType: 'text', inputType: 'radio', options: ['Reactive', 'Non-reactive'] }),
    col('preg', 'PREG', 6, { valueType: 'boolean', inputType: 'boolean' }),
    col('note', 'MORPH', 7, { valueType: 'text', inputType: 'textarea' }),
    col('comm', 'COMMENT', 8, { valueType: 'text', inputType: 'text' }),
  ],
};

function col(id: string, code: string, order: number, extra: Record<string, unknown> = {}) {
  return {
    _id: id,
    code,
    name: code,
    unit: '',
    valueType: 'numeric',
    inputType: 'number',
    options: [],
    references: [],
    interpretation: [],
    order,
    required: false,
    visible: true,
    isCalculated: false,
    interval: null,
    ...extra,
  };
}

function render(item: unknown = ITEM) {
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
      provideLabResultEntry(),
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

describe('the result-entry form renders', () => {
  it('renders before the sheet arrives', () => {
    expect(render()).toBeTruthy();
  });

  it('renders every input type and fills the calculated column as sources are typed', async () => {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) {
      request.flush(SHEET);
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    // Every row made it onto the screen.
    for (const code of ['HGB', 'HCT', 'RBC', 'MCV', 'GLU-U', 'HBSAG', 'PREG', 'MORPH', 'COMMENT']) {
      expect(host.textContent).toContain(code);
    }
    // One control per kind, from the domain word the server sent. A pick-list
    // is the only thing left that opens; a radio and a yes/no are both rows of
    // buttons now.
    expect(host.querySelectorAll('sa-select').length).toBe(1);
    expect(host.querySelectorAll('status-changer').length).toBe(2); // radio + boolean

    // Type the sources; the derived value follows without a save.
    const form = fixture.componentInstance as unknown as {
      setValue(column: unknown, value: string): void;
    };
    form.setValue(SHEET.parameters[1], '42');
    form.setValue(SHEET.parameters[2], '4.5');
    fixture.detectChanges();
    // A derived value shows in its own read-only FIELD, like every other value on
    // the sheet — so it is an input's value and not text on the page, and
    // `ngModel` writes it to the DOM a microtask later.
    await fixture.whenStable();
    fixture.detectChanges();
    const values = [...host.querySelectorAll('input')].map((input) => input.value);
    expect(values).toContain('93.3');

    // And an abnormal value previews its reading against the patient's interval —
    // as an arrow ON the field (the `[control-extra]` slot), not a badge beside it.
    form.setValue(SHEET.parameters[0], '6');
    await fixture.whenStable();
    fixture.detectChanges();
    const hgb = [...host.querySelectorAll('[data-result-field]')].find((field) =>
      field.textContent!.includes('HGB'),
    )!;
    expect(hgb.querySelector('[control-extra] sa-icon')).not.toBeNull();
    expect(host.textContent).not.toContain('[object Object]');
  });
});

/**
 * A picture can be attached before the result exists.
 *
 * On the server a picture hangs off a RESULT, and on a first entry there is no
 * result until the numbers are saved. That was the technician's problem: save
 * the numbers, reopen the item, then attach. Now the picture waits in the modal
 * and the save that creates the result sends it — one pass at the bench.
 */
type PictureModal = {
  waiting: () => { key: string; caption: string; name: string }[];
  images: () => unknown[];
  resultId: () => string | null;
  caption: { set(value: string): void };
  pickImage(event: Event): Promise<void>;
  removeWaiting(key: string): void;
  setValue(column: unknown, value: string): void;
  submit(): void;
};

/** A file picked from the bench, through a real `change` on a real input. */
function pick(fixture: { nativeElement: unknown }, name = 'sediment.png'): Event {
  const input = (fixture.nativeElement as HTMLElement).querySelector('input[type="file"]')!;
  const file = new File([new Uint8Array([1, 2, 3])], name, { type: 'image/png' });
  Object.defineProperty(input, 'files', { value: [file], configurable: true });
  return { target: input } as unknown as Event;
}

describe('a picture attached before the result is saved', () => {
  async function ready() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    // An analysis that takes pictures — a urine sediment (`acceptsImages` on the test).
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush({ ...SHEET, acceptsImages: true });
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, modal: fixture.componentInstance as unknown as PictureModal };
  }

  it('offers the picker on a first entry, with nothing saved', async () => {
    const { fixture, modal } = await ready();
    const host = fixture.nativeElement as HTMLElement;

    expect(modal.resultId()).toBeNull();
    // The uploader is there; the old "save the numbers first" line is not.
    expect(host.querySelector('input[type="file"]')).not.toBeNull();
    expect(host.textContent).not.toContain('lis.results.images.saveFirst');
  });

  it('holds the picked picture, shows it, and lets it be dropped again', async () => {
    const { fixture, modal } = await ready();
    modal.caption.set('Pus cells, ×400');
    await modal.pickImage(pick(fixture));
    fixture.detectChanges();

    expect(modal.waiting()).toHaveLength(1);
    expect(modal.waiting()[0].caption).toBe('Pus cells, ×400');
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-waiting-image]')).toHaveLength(1);
    // Nothing was sent: there is no result to send it to.
    TestBed.inject(HttpTestingController).expectNone((req) => req.url.includes('/images'));

    modal.removeWaiting(modal.waiting()[0].key);
    fixture.detectChanges();
    expect(modal.waiting()).toHaveLength(0);
    expect(host.querySelector('[data-waiting-image]')).toBeNull();
  });

  it('sends it with the save, against the result that save just made', async () => {
    const { fixture, http, modal } = await ready();
    await modal.pickImage(pick(fixture));
    modal.setValue(SHEET.parameters[0], '13.5');
    fixture.detectChanges();

    modal.submit();
    http
      .expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'))
      .flush({ _id: 'r-1', items: [] });
    await fixture.whenStable();

    // Addressed to the new result, and carrying the file itself.
    const upload = http.expectOne((req) => req.method === 'POST' && req.url.includes('/r-1/images'));
    expect(upload.request.body).toBeInstanceOf(FormData);
    expect((upload.request.body as FormData).get('file')).toBeInstanceOf(Blob);
  });
});


/**
 * Pictures are a setting of the ANALYSIS: a urine sediment takes them, a
 * fasting sugar does not. The form offers the section only where they are
 * taken — and keeps one already on a result removable after the analysis
 * stops taking new ones.
 */
describe('pictures only where the analysis takes them', () => {
  async function ready(sheet: object, item: unknown = ITEM) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(sheet);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('shows the analyser’s histograms to look at — drawn as the report draws them — and none when it sent none', async () => {
    const curve = Array.from({ length: 64 }, (_, i) => (i * 3) % 90);
    const host = await ready({
      ...SHEET,
      histograms: [
        { kind: 'wbc', points: curve, lines: [10, 40] },
        { kind: 'rbc', src: 'data:image/png;base64,iVBORw0KGgo=' },
      ],
    });
    const figures = [...host.querySelectorAll('[data-result-histograms] figure')];
    expect(figures.map((figure) => figure.getAttribute('data-kind'))).toEqual(['wbc', 'rbc']);
    expect(figures[0].querySelector('[data-histogram-curve]')).not.toBeNull();
    expect(figures[1].querySelector('[data-histogram-image]')).not.toBeNull();

    expect((await ready(SHEET)).querySelector('[data-result-histograms]')).toBeNull();
  });

  it('a fasting sugar shows no pictures section at all', async () => {
    const host = await ready({ ...SHEET, acceptsImages: false });
    expect(host.querySelector('[data-result-images]')).toBeNull();
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });

  it('an older API that says nothing about it shows none either', async () => {
    const host = await ready(SHEET);
    expect(host.querySelector('[data-result-images]')).toBeNull();
  });

  it('a urine sediment offers the picker', async () => {
    const host = await ready({ ...SHEET, acceptsImages: true });
    expect(host.querySelector('[data-result-images]')).not.toBeNull();
    expect(host.querySelector('input[type="file"]')).not.toBeNull();
    expect(host.querySelector('[data-images-closed]')).toBeNull();
  });

  it('pictures already on a result stay, removable, after the analysis stops taking new ones', async () => {
    const withPicture = {
      ...ITEM,
      result: { _id: 'r-1', items: [{ parameter: 'hgb', value: '13' }], images: [{ _id: 'img-1', name: 'sediment.png' }] },
    };
    const host = await ready({ ...SHEET, acceptsImages: false }, withPicture);
    expect(host.querySelector('[data-result-images]')).not.toBeNull();
    expect(host.querySelector('[data-images-closed]')!.textContent).toContain('lis.results.images.closed');
    expect(host.querySelector('input[type="file"]')).toBeNull();
  });
});

/**
 * The sheet is a FORM, not a spreadsheet.
 *
 * It used to be a table of five cells per parameter — name, value, unit,
 * interval, reading — which reads across rather than down and fitted about
 * eight parameters on a screen. Now each parameter is a labelled control in a
 * grid: the unit rides beside the label, the interval sits under the field, and
 * the reading is drawn ON the field as the arrow a technologist already looks
 * for. Three of those fit where one row did.
 *
 * Rendering is the only check that sees any of this. A wrong `@case`, a slot
 * name nothing selects, a label input a component does not have — every one of
 * them compiles, and some of them fail silently forever.
 */
describe('how the sheet is laid out', () => {
  async function ready() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as {
      setValue(column: unknown, value: string): void;
      valueOf(column: unknown): string;
    };
    return { fixture, host: fixture.nativeElement as HTMLElement, modal };
  }

  it('lays the parameters out as a grid, one field each, and not as a table', async () => {
    const { host } = await ready();

    expect(host.querySelector('[data-result-grid]')).not.toBeNull();
    expect(host.querySelector('[data-result-grid] table')).toBeNull();
    expect(host.querySelectorAll('[data-result-field]')).toHaveLength(SHEET.parameters.length);
  });

  it('gives every field its own label, with the unit beside it', async () => {
    const { host } = await ready();

    const labels = [...host.querySelectorAll('[data-result-field] label')].map((el) =>
      el.textContent!.replace(/s+/g, ' ').trim(),
    );
    // Every parameter that carries a control is labelled by name.
    for (const code of ['HGB', 'GLU-U', 'HBSAG', 'PREG', 'MORPH', 'COMMENT']) {
      expect(labels.some((text) => text.includes(code))).toBe(true);
    }
    // And the unit is part of the label rather than a column of its own.
    expect(labels.find((text) => text.startsWith('HGB'))).toContain('g/dL');
  });

  it('carries the interval on the field it judges, and says whose it is', async () => {
    const { host } = await ready();

    const hgb = [...host.querySelectorAll('[data-result-field]')].find((el) =>
      el.textContent!.includes('HGB'),
    )!;

    // On the field itself rather than a line under it: the sheet is three
    // columns of controls, and a line of small print per control doubled its
    // height. `title` is what a technologist reads on hover.
    const described = [...hgb.querySelectorAll('[title]')].map((el) => el.getAttribute('title')!);
    expect(described.some((text) => text.includes('12'))).toBe(true);
    expect(described.some((text) => text.includes('أنثى بالغة'))).toBe(true);
  });

  it('gives a paragraph the whole width and everything else one cell', async () => {
    const { host } = await ready();

    const wide = [...host.querySelectorAll('[data-result-field]')].filter((el) =>
      el.classList.contains('col-span-full'),
    );
    expect(wide).toHaveLength(1);
    expect(wide[0].textContent).toContain('MORPH');
  });
});

/**
 * The out-of-range mark, on the value rather than beside it.
 *
 * `<sa-control>` projects a slot at the end of the field — `[control-extra]` —
 * and that is where an arrow belongs: a technologist reads the number and the
 * arrow as one thing. The slot is claimed by a wrapper that is always rendered,
 * because content projection matches the nodes a component was DECLARED with
 * and a control-flow block is a template of its own: an `@if` written straight
 * onto the projected element yields a slot nothing ever fills, silently.
 */
describe('the arrow beside a reading', () => {
  async function ready() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as {
      setValue(column: unknown, value: string): void;
      valueOf(column: unknown): string;
    };
    return { fixture, host: fixture.nativeElement as HTMLElement, modal };
  }

  /** The arrow the HGB field is currently showing, and what it is painted with. */
  function arrow(fixture: { debugElement: { query(by: unknown): unknown } }, host: HTMLElement) {
    const slot = [...host.querySelectorAll('[data-result-field]')]
      .find((el) => el.textContent!.includes('HGB'))!
      .querySelector('[control-extra]')!;
    const icon = fixture.debugElement.query(By.css('[control-extra] sa-icon')) as {
      componentInstance?: { icon(): string };
    } | null;
    return { slot, name: icon?.componentInstance?.icon() ?? '' };
  }

  it('shows nothing while the field is empty, and nothing when it is in range', async () => {
    const { fixture, host, modal } = await ready();

    expect(arrow(fixture, host).name).toBe('');

    modal.setValue(SHEET.parameters[0], '13.5');
    fixture.detectChanges();
    expect(host.querySelector('[control-extra] sa-icon')).toBeNull();
  });

  it('points DOWN for a low reading and paints a critical one red', async () => {
    const { fixture, host, modal } = await ready();

    // Under the profile's critical low of 7.
    modal.setValue(SHEET.parameters[0], '6');
    fixture.detectChanges();

    const { slot, name } = arrow(fixture, host);
    expect(name).toBe('arrow-down');
    expect(slot.className).toContain('text-error-600');
  });

  it('points UP for a high reading, in the amber of an advisory flag', async () => {
    const { fixture, host, modal } = await ready();

    // Over the profile's normal top of 15, but not critical.
    modal.setValue(SHEET.parameters[0], '16');
    fixture.detectChanges();

    const { slot, name } = arrow(fixture, host);
    expect(name).toBe('arrow-up');
    expect(slot.className).toContain('text-warning-600');
  });
});

/**
 * A set of options is a row of buttons.
 *
 * `status-changer` hands back the id of the option that was pressed, and here
 * the ids ARE the readings — 'Reactive', 'yes'. It used to coerce every value
 * through `Number()`, which is right for the catalogue screens it was written for
 * and `NaN` for a word: the control painted nothing selected while the form held
 * a perfectly good answer.
 */
describe('picking an option', () => {
  async function ready() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as {
      setValue(column: unknown, value: string): void;
      valueOf(column: unknown): string;
    };
    return { fixture, host: fixture.nativeElement as HTMLElement, modal };
  }

  it('writes the option itself, and shows it as the one chosen', async () => {
    const { fixture, host, modal } = await ready();

    const group = host.querySelectorAll('status-changer')[0];
    const buttons = [...group.querySelectorAll('button')];
    expect(buttons.map((b) => b.textContent!.trim())).toEqual(['Reactive', 'Non-reactive']);

    buttons[0].click();
    fixture.detectChanges();

    expect(modal.valueOf(SHEET.parameters[5])).toBe('Reactive');
    expect(buttons[0].getAttribute('aria-pressed')).toBe('true');
    expect(buttons[1].getAttribute('aria-pressed')).toBe('false');
  });

  it('answers a yes/no the same way', async () => {
    const { fixture, host, modal } = await ready();

    const group = host.querySelectorAll('status-changer')[1];
    [...group.querySelectorAll('button')][0].click();
    fixture.detectChanges();

    expect(modal.valueOf(SHEET.parameters[6])).toBe('yes');
  });
});

describe('earlier results in the entry form', () => {
  async function withSheet() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement };
  }

  it('fetches nothing until asked, then shows each field its own earlier readings', async () => {
    const { fixture, http, host } = await withSheet();
    expect(http.match((req) => req.url.includes('/previous'))).toHaveLength(0);
    expect(host.querySelectorAll('[data-previous-readings]')).toHaveLength(0);

    (fixture.componentInstance as unknown as { togglePrevious(): void }).togglePrevious();
    const [request] = http.match((req) => req.url.includes('/visit-items/item1/previous'));
    request.flush([
      { date: '2026-03-12T09:00:00.000Z', values: { hgb: { value: '11.2', flag: 'low' } } },
      { date: '2026-01-05T09:00:00.000Z', values: { hgb: { value: '12.8', flag: 'normal' }, hct: { value: '39', flag: 'normal' } } },
    ]);
    await fixture.whenStable();
    fixture.detectChanges();

    const lines = host.querySelectorAll('[data-previous-readings]');
    // One line under every field.
    expect(lines).toHaveLength(SHEET.parameters.length);
    const hgb = lines[0].textContent!;
    expect(hgb).toContain('12/03/26');
    expect(hgb).toContain('11.2');
    expect(hgb).toContain('12.8');
    // A field no earlier visit entered says so rather than staying blank.
    expect(lines[2].textContent).toContain('noneForField');
  });

  it('offers the earlier-results button once the sheet is in', async () => {
    const { host } = await withSheet();
    expect(host.querySelector('[data-toggle-previous]')).not.toBeNull();
  });
});

describe('a column kept off the entry form', () => {
  it('is not offered, while the rest of the sheet is', async () => {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    const sheet = {
      ...SHEET,
      parameters: SHEET.parameters.map((column) =>
        column.code === 'RBC' ? { ...column, showInEntry: false } : column,
      ),
    };
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(sheet);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-result-field]')).toHaveLength(SHEET.parameters.length - 1);
    expect(host.textContent).not.toContain('RBC');
    expect(host.textContent).toContain('HGB');
  });
});

describe('amending what an analyser sent', () => {
  const FROM_ANALYSER = {
    ...ITEM,
    result: {
      _id: 'res1',
      status: 'resulted',
      entrySource: { kind: 'instrument', instrumentName: 'Sysmex XN-1000' },
      items: [
        { parameter: 'hgb', value: '13.1', flag: 'normal', instrumentFlags: ['H'] },
        { parameter: 'hct', value: '39', flag: 'normal' },
      ],
    },
  };

  async function ready(item: unknown) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('says the analyser sent them, and keeps its flags under the field', async () => {
    const host = await ready(FROM_ANALYSER);
    expect(host.querySelector('[data-entry-instrument]')!.textContent).toContain('lis.results.enteredByAnalyser');
    const flags = [...host.querySelectorAll('[data-entry-instrument-flags]')];
    expect(flags).toHaveLength(1);
    expect(flags[0].closest('[data-result-field]')!.textContent).toContain('HGB');
    expect(flags[0].textContent).toContain('H');
  });

  it('says nothing of an analyser on a first entry', async () => {
    const host = await ready(ITEM);
    expect(host.querySelector('[data-entry-instrument]')).toBeNull();
    expect(host.querySelector('[data-entry-instrument-flags]')).toBeNull();
  });
});

/**
 * A unit and a range for ONE result — a sample sent out, another method —
 * while the catalogue stays as it is. Two switches under every typed field,
 * off by default; on, they show their boxes, started from the catalogue.
 */
describe('a custom unit and reference range, for this result only', () => {
  type Column = { _id: string };
  type Modal = {
    columns(): Column[];
    setValue(column: Column, value: string): void;
    setCustom(column: Column, patch: Record<string, unknown>): void;
    customOf(column: Column): { unitOn: boolean; unit: string; rangeOn: boolean; from: string; to: string; text: string } | undefined;
    reading(column: Column): string | null;
    customMessage(column: Column): string;
    canSave(): boolean;
    submit(): void;
  };

  /** A sheet of the one column with this code — an analysis that measures a single value. */
  const only = (code: string, extra: Record<string, unknown> = {}) => ({
    ...SHEET,
    parameters: [{ ...SHEET.parameters.find((p) => p.code === code)!, ...extra }],
  });

  async function ready(item: unknown = ITEM, sheet: unknown = SHEET) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(sheet as object);
    await fixture.whenStable();
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as Modal;
    const column = (id: string) => modal.columns().find((c) => c._id === id)!;
    const field = (code: string) =>
      [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-result-field]')].find((el) => el.textContent!.includes(code))!;
    const settle = async () => {
      await fixture.whenStable();
      fixture.detectChanges();
    };
    const rangeLine = () => (fixture.nativeElement as HTMLElement).querySelector('[data-normal-range]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    return { fixture, http, modal, column, field, settle, rangeLine, host: fixture.nativeElement as HTMLElement };
  }

  it('on a sheet of many fields, offers neither the switches nor a written range', async () => {
    const { host } = await ready();
    expect(host.querySelectorAll('[data-result-field]')).toHaveLength(SHEET.parameters.length);
    expect(host.querySelector('[data-custom-switches]')).toBeNull();
    expect(host.querySelector('[data-normal-range]')).toBeNull();
  });

  it('under a one-value analysis, offers both switches, off and with no boxes, and writes the normal range out', async () => {
    const { host, rangeLine } = await ready(ITEM, only('HGB'));
    expect(host.querySelectorAll('[data-custom-switches]')).toHaveLength(1);
    expect(host.querySelector('[data-custom-unit-switch]')).not.toBeNull();
    expect(host.querySelector('[data-custom-range-switch]')).not.toBeNull();
    expect(host.querySelector('[data-custom-unit]')).toBeNull();
    expect(host.querySelector('[data-custom-range]')).toBeNull();
    // The range, its unit, and whose it is — the tooltip's facts, on the sheet.
    expect(rangeLine()).toBe('lis.results.fields.normalRange: 12 – 15 g/dL · أنثى بالغة');
  });

  it('counts the fields OFFERED: a second column kept off the form leaves a one-value sheet', async () => {
    const sheet = { ...SHEET, parameters: [SHEET.parameters[0], { ...SHEET.parameters[1], showInEntry: false }] };
    const { host } = await ready(ITEM, sheet);
    expect(host.querySelectorAll('[data-result-field]')).toHaveLength(1);
    expect(host.querySelectorAll('[data-custom-switches]')).toHaveLength(1);
    expect(host.querySelector('[data-normal-range]')).not.toBeNull();
  });

  it('says what the written range is when there is none to give', async () => {
    // Intervals in the catalogue, none for this patient: said, not guessed.
    let view = await ready(ITEM, only('HCT', { references: [{ gender: 'male' }] }));
    expect(view.rangeLine()).toBe('lis.results.noInterval');
    // None in the catalogue at all.
    view = await ready(ITEM, only('HCT'));
    expect(view.rangeLine()).toBe('lis.results.fields.normalRange: —');
  });

  it('follows the switches: a custom range says so, a custom unit alone is not judged', async () => {
    const { modal, column, settle, rangeLine, host } = await ready(ITEM, only('HGB'));
    modal.setCustom(column('hgb'), { rangeOn: true, from: '10', to: '18' });
    await settle();
    expect(rangeLine()).toBe('lis.results.fields.normalRange: 10 – 18 g/dL (lis.results.custom.short)');

    modal.setCustom(column('hgb'), { rangeOn: false, unitOn: true, unit: 'mmol/L' });
    await settle();
    expect(rangeLine()).toBeNull();
    expect(host.querySelector('[data-custom-unjudged]')).not.toBeNull();
  });

  it('turned on, shows its boxes, started from what the catalogue says', async () => {
    const one = await ready(ITEM, only('HGB'));
    one.modal.setCustom(one.column('hgb'), { unitOn: true, rangeOn: true });
    await one.settle();

    expect(one.field('HGB').querySelector('[data-custom-unit]')).not.toBeNull();
    expect(one.field('HGB').querySelector('[data-custom-from]')).not.toBeNull();
    expect(one.modal.customOf(one.column('hgb'))).toMatchObject({ unit: 'g/dL', from: '12', to: '15' });

    // A text reading takes its range in words alone.
    const text = await ready(ITEM, only('COMMENT'));
    text.modal.setCustom(text.column('comm'), { rangeOn: true });
    await text.settle();
    expect(text.field('COMMENT').querySelector('[data-custom-text]')).not.toBeNull();
    expect(text.field('COMMENT').querySelector('[data-custom-from]')).toBeNull();
  });

  it('previews the reading as the server will judge it', async () => {
    const { modal, column } = await ready();
    const hgb = column('hgb');
    modal.setValue(hgb, '6');
    expect(modal.reading(hgb)).toBe('critical_low');

    // A custom range in the same unit keeps the catalogue's critical limits…
    modal.setCustom(hgb, { rangeOn: true, from: '10', to: '18' });
    expect(modal.reading(hgb)).toBe('critical_low');
    // …in another unit it is judged against the custom range alone…
    modal.setCustom(hgb, { unitOn: true, unit: 'mmol/L', from: '3.9', to: '5.5' });
    expect(modal.reading(hgb)).toBe('high');
    // …and in another unit with no range, not at all.
    modal.setCustom(hgb, { rangeOn: false });
    expect(modal.reading(hgb)).toBe('normal');
  });

  it('sends them with their reading — and nothing for a switch that is off', async () => {
    const { modal, column, http } = await ready();
    modal.setValue(column('hgb'), '6');
    modal.setCustom(column('hgb'), { unitOn: true, unit: 'mmol/L', rangeOn: true, from: '3.9', to: '6.1', text: '' });
    modal.setValue(column('comm'), 'fine');
    modal.submit();

    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    const items = post.request.body.items as Record<string, unknown>[];
    expect(items.find((entry) => entry['parameterId'] === 'hgb')).toEqual({
      parameterId: 'hgb',
      value: '6',
      unit: 'mmol/L',
      referenceRange: { normalFrom: 3.9, normalTo: 6.1 },
    });
    expect(items.find((entry) => entry['parameterId'] === 'comm')).toEqual({ parameterId: 'comm', value: 'fine' });
  });

  it('holds the save while a switch is on with nothing usable in it, and says why', async () => {
    const { modal, column, field, settle } = await ready(ITEM, only('HGB'));
    const hgb = column('hgb');
    modal.setValue(hgb, '13');
    expect(modal.canSave()).toBe(true);

    modal.setCustom(hgb, { rangeOn: true, from: '', to: '', text: '' });
    await settle();
    expect(modal.canSave()).toBe(false);
    expect(field('HGB').querySelector('[data-custom-problem]')!.textContent).toContain('lis.results.custom.problem.range-empty');

    modal.setCustom(hgb, { from: '9', to: '3' });
    expect(modal.customMessage(hgb)).toBe('lis.results.custom.problem.range-reversed');

    modal.setCustom(hgb, { rangeOn: false, unitOn: true, unit: ' ' });
    expect(modal.customMessage(hgb)).toBe('lis.results.custom.problem.unit-required');
    modal.setCustom(hgb, { unitOn: false });
    expect(modal.canSave()).toBe(true);
  });

  it('an amendment starts with them on, where the stored reading had them — and shows them there, even among many fields', async () => {
    const { modal, column, field, settle, host } = await ready({
      ...ITEM,
      result: {
        _id: 'r-1',
        items: [
          { parameter: 'hgb', value: '6', flag: 'high', unit: 'mmol/L', referenceRange: { source: 'custom', normalFrom: 3.9, normalTo: 5.5 } },
          { parameter: 'hct', value: '39', flag: 'normal', referenceRange: { source: 'profile', normalFrom: 36, normalTo: 46 } },
        ],
      },
    });
    expect(modal.customOf(column('hgb'))).toMatchObject({ unitOn: true, unit: 'mmol/L', rangeOn: true, from: '3.9', to: '5.5' });
    expect(modal.customOf(column('hct'))).toMatchObject({ unitOn: false, rangeOn: false });

    // A blood count offers no switches — except under the reading saved with
    // them, which must stay visible to be turned off.
    expect(host.querySelectorAll('[data-custom-switches]')).toHaveLength(1);
    expect(field('HGB').querySelector('[data-custom-switches]')).not.toBeNull();
    modal.setCustom(column('hgb'), { unitOn: false, rangeOn: false });
    await settle();
    expect(field('HGB').querySelector('[data-custom-switches]')).not.toBeNull();
  });
});

/**
 * Amending a VERIFIED result. Saving reopens it for sign-off, and the server
 * takes that only with a written reason — so the form asks for one first, will
 * not save without it, and sends it.
 */
describe('amending a verified result', () => {
  const VERIFIED = {
    _id: 'item1',
    status: 'verified',
    test: { _id: 'cbc', name: 'CBC' },
    result: { _id: 'r-1', status: 'verified', items: [{ parameter: 'hgb', value: '13', flag: 'normal' }] },
  };
  type Modal = { canSave(): boolean; reason: { set(value: string): void }; submit(): void; setValue(column: unknown, value: string): void };

  async function ready(item: unknown) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement, modal: fixture.componentInstance as unknown as Modal };
  }

  it('asks for the reason above the values, and says what saving does', async () => {
    const { host } = await ready(VERIFIED);
    expect(host.querySelector('[data-amend-verified]')!.textContent).toContain('lis.results.amendVerified.hint');
    expect(host.querySelector('[data-amend-reason]')).not.toBeNull();
  });

  it('will not save without a reason, nor with one past the server’s limit', async () => {
    const { modal } = await ready(VERIFIED);
    modal.setValue(SHEET.parameters[0], '13.5');
    expect(modal.canSave()).toBe(false);
    modal.reason.set('   ');
    expect(modal.canSave()).toBe(false);
    modal.reason.set('x'.repeat(501));
    expect(modal.canSave()).toBe(false);
    modal.reason.set('typed 31 for 13');
    expect(modal.canSave()).toBe(true);
  });

  it('sends the reason, trimmed, with the values', async () => {
    const { modal, http } = await ready(VERIFIED);
    modal.setValue(SHEET.parameters[0], '13.5');
    modal.reason.set('  typed 31 for 13  ');
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body.amendmentReason).toBe('typed 31 for 13');
  });

  // The owner, 2026-12-06: «تعديل النتيجة يكون ليه إعداد يخفي سبب التعديل».
  it('where the laboratory amends without a reason, asks none and sends none', async () => {
    const { fixture, host, modal, http } = await ready(VERIFIED);
    for (const request of http.match((req) => req.url.endsWith('/visit-settings') && req.method === 'GET')) {
      request.flush({ amendWithoutReason: true });
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(host.querySelector('[data-amend-reason]')).toBeNull();
    expect(host.querySelector('[data-amend-verified]')).toBeNull();
    modal.setValue(SHEET.parameters[0], '13.5');
    expect(modal.canSave()).toBe(true);
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body).not.toHaveProperty('amendmentReason');
  });

  it('an unsigned result is amended as before — no reason asked, none sent', async () => {
    const { host, modal, http } = await ready({ ...VERIFIED, status: 'resulted', result: { ...VERIFIED.result, status: 'resulted' } });
    expect(host.querySelector('[data-amend-reason]')).toBeNull();
    modal.setValue(SHEET.parameters[0], '13.5');
    expect(modal.canSave()).toBe(true);
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body).not.toHaveProperty('amendmentReason');
  });
});

/**
 * A culture: the form asks for what grew and each organism's sensitivities,
 * from the laboratory's lists, and sends them with the values.
 */
describe('a culture on the entry form', () => {
  const CULTURE_SHEET = { ...SHEET, parameters: [], isCulture: true };
  const LISTS = {
    organisms: [{ code: 'ECOLI', name: 'Escherichia coli', group: 'gram_negative', panel: 'GN-URINE' }],
    antibiotics: [{ code: 'NIT', name: 'Nitrofurantoin' }],
    panels: [{ code: 'GN-URINE', name: 'Gram-negative — urine', antibiotics: ['NIT'] }],
    isDefault: true,
  };
  type Modal = {
    canSave(): boolean;
    submit(): void;
    culture: { set(value: unknown): void; (): unknown };
    microLists(): unknown;
  };

  async function ready(item: unknown = ITEM, sheet: object = CULTURE_SHEET) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(sheet);
    await fixture.whenStable();
    for (const request of http.match((req) => req.url.endsWith('/microbiology'))) request.flush(LISTS);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement, modal: fixture.componentInstance as unknown as Modal };
  }

  it('asks for the culture, from the laboratory’s lists — and does not call a parameterless culture empty', async () => {
    const { host, modal } = await ready();
    expect(host.querySelector('lab-culture-entry')).not.toBeNull();
    expect(modal.microLists()).toMatchObject({ organisms: [{ code: 'ECOLI' }] });
    expect(host.textContent).not.toContain('lis.results.noParameters');
  });

  it('will not save until the growth is chosen, then sends it with no values of its own', async () => {
    const { modal, http } = await ready();
    expect(modal.canSave()).toBe(false);
    modal.culture.set({ growth: 'no_growth', isolates: [] });
    expect(modal.canSave()).toBe(true);
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body).toMatchObject({ items: [], culture: { growth: 'no_growth', isolates: [] } });
  });

  it('an amendment reopens on the culture that was saved', async () => {
    const saved = {
      growth: 'growth',
      isolates: [{ organism: { code: 'ECOLI', name: 'Escherichia coli' }, antibiotics: [{ code: 'NIT', name: 'Nitrofurantoin', result: 'S' }] }],
    };
    const { modal } = await ready({ ...ITEM, result: { _id: 'r-1', items: [], culture: saved } });
    expect(modal.culture()).toMatchObject({ growth: 'growth', isolates: [{ code: 'ECOLI', antibiotics: [{ name: 'Nitrofurantoin', result: 'S' }] }] });
  });

  it('an analysis that is not a culture asks for none, and fetches no lists', async () => {
    const { host, http } = await ready(ITEM, SHEET);
    expect(host.querySelector('lab-culture-entry')).toBeNull();
    http.expectNone((req) => req.url.endsWith('/microbiology'));
  });
});

/**
 * Text with suggestions (`inputType: 'combo'`): the options are offered as it
 * is typed, and whatever is typed is the value — "Calcium oxalate ++".
 */
describe('a field with suggestions', () => {
  const CRYSTALS_SHEET = {
    ...SHEET,
    parameters: [
      col('crys', 'U-CRYS', 0, { valueType: 'text', inputType: 'combo', options: ['Not seen', 'Calcium oxalate', 'Uric acid'] }),
    ],
  };
  type Modal = { setValue(column: unknown, value: string): void; canSave(): boolean; submit(): void; rowMessage(column: unknown): string };

  async function ready() {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(CRYSTALS_SHEET);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement, modal: fixture.componentInstance as unknown as Modal };
  }

  it('draws a combobox offering the parameter’s options', async () => {
    const { host } = await ready();
    const combo = host.querySelector('sa-combobox[data-entry-combo]');
    expect(combo).not.toBeNull();
    expect(combo!.textContent).toContain('U-CRYS');
  });

  it('saves a typed value the list does not have, as typed', async () => {
    const { modal, http } = await ready();
    const crystals = CRYSTALS_SHEET.parameters[0];
    modal.setValue(crystals, 'Calcium oxalate ++');
    expect(modal.rowMessage(crystals)).toBe('');
    expect(modal.canSave()).toBe(true);
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body.items).toEqual([{ parameterId: 'crys', value: 'Calcium oxalate ++' }]);
  });
});

/** The final result of a culture read on the bench starts from what was noted there. */
describe('a culture’s final result, after its readings', () => {
  it('starts on a growth, with the colony count the bench noted', async () => {
    const item = {
      ...ITEM,
      status: 'in_progress',
      cultureLog: [
        { stage: 'plated', at: '2026-11-10T09:00:00Z' },
        { stage: 'growth', count: '>100,000 CFU/mL', at: '2026-11-11T09:00:00Z' },
      ],
    };
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush({ ...SHEET, parameters: [], isCulture: true });
    await fixture.whenStable();
    const culture = (fixture.componentInstance as unknown as { culture: () => unknown }).culture();
    expect(culture).toMatchObject({ growth: 'growth', isolates: [{ count: '>100,000 CFU/mL' }] });
  });
});

/**
 * A parameter's default — "Yellow" for a urine colour: a FIRST entry starts
 * the field there, the form says how many it filled, and one press empties
 * the untouched ones. An amendment starts from what was saved.
 */
describe('a first entry starts from the defaults', () => {
  const URINE = {
    visitItem: 'item1',
    context: {},
    parameters: [
      col('col', 'U-COL', 0, { valueType: 'text', inputType: 'radio', options: ['Pale yellow', 'Yellow', 'Amber'], defaultValue: 'Yellow' }),
      col('asp', 'U-ASP', 1, { valueType: 'text', inputType: 'select', options: ['Clear', 'Turbid'], defaultValue: 'Clear' }),
      col('ph', 'U-PH', 2, { entryMin: 4, entryMax: 9, defaultValue: '6' }),
      // Stale: its option has left the list since — never put in front of a technician.
      col('pro', 'U-PRO', 3, { valueType: 'text', inputType: 'select', options: ['Nil', '+'], defaultValue: 'Negative' }),
      // Kept off the form: not shown, so not sent either.
      col('hid', 'U-HID', 4, { valueType: 'text', inputType: 'text', defaultValue: 'x', showInEntry: false }),
      col('rbc', 'U-RBC', 5, { valueType: 'text', inputType: 'text' }),
    ],
  };
  type Modal = {
    values(): Record<string, string>;
    setValue(column: unknown, value: string): void;
    untouchedDefaults(): number;
    clearDefaults(): void;
    submit(): void;
  };

  async function ready(item: unknown = ITEM) {
    const fixture = render(item);
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(URINE);
    await fixture.whenStable();
    fixture.detectChanges();
    const column = (id: string) => URINE.parameters.find((entry) => entry._id === id)!;
    return { fixture, http, column, host: fixture.nativeElement as HTMLElement, modal: fixture.componentInstance as unknown as Modal };
  }

  it('fills each field from its default — but not a stale one, nor one kept off the form', async () => {
    const { modal, host } = await ready();
    expect(modal.values()).toEqual({ col: 'Yellow', asp: 'Clear', ph: '6', pro: '', hid: '', rbc: '' });
    expect(host.querySelector('[data-defaults-filled]')!.textContent).toContain('lis.results.defaults.filled');
    expect(modal.untouchedDefaults()).toBe(3);
  });

  it('counts only the defaults still untouched, and clears exactly those', async () => {
    const { modal, column, fixture, host } = await ready();
    modal.setValue(column('col'), 'Amber');
    expect(modal.untouchedDefaults()).toBe(2);
    modal.setValue(column('rbc'), '0-2');
    modal.clearDefaults();
    fixture.detectChanges();
    expect(modal.values()).toEqual(expect.objectContaining({ col: 'Amber', asp: '', ph: '', rbc: '0-2' }));
    expect(host.querySelector('[data-defaults-filled]')).toBeNull();
  });

  it('posts a default like a typed value', async () => {
    const { modal, http } = await ready();
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body.items).toEqual([
      { parameterId: 'col', value: 'Yellow' },
      { parameterId: 'asp', value: 'Clear' },
      { parameterId: 'ph', value: '6' },
    ]);
  });

  it('an amendment starts from what was saved — a reading left blank stays blank', async () => {
    const { modal, host } = await ready({
      ...ITEM,
      result: { _id: 'r-1', status: 'resulted', items: [{ parameter: 'col', value: 'Amber', flag: 'normal' }] },
    });
    expect(modal.values()).toEqual(expect.objectContaining({ col: 'Amber', asp: '', ph: '' }));
    expect(host.querySelector('[data-defaults-filled]')).toBeNull();
  });
});

/**
 * A Positive / Negative answer is one press: the form shows such a pick-list
 * as buttons even where the laboratory's catalogue still stores it as a list
 * to open — and saves the same option either way.
 */
describe('a Positive / Negative pick-list', () => {
  const SEROLOGY = {
    visitItem: 'item1',
    context: {},
    parameters: [
      col('nit', 'U-NIT', 0, { valueType: 'text', inputType: 'select', options: ['Negative', 'Positive'] }),
      col('crp', 'CRP-Q', 1, { valueType: 'text', inputType: 'select', options: ['Negative', 'Weakly positive', 'Positive'] }),
      col('pro', 'U-PRO', 2, { valueType: 'text', inputType: 'select', options: ['Negative', 'Trace', '+', '++'] }),
    ],
  };

  it('is a row of buttons; any other list stays a list', async () => {
    const fixture = render();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.includes('/sheet'))) request.flush(SEROLOGY);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const kind = (code: string) =>
      [...host.querySelectorAll('[data-result-field]')]
        .find((field) => field.textContent?.includes(code))!
        .querySelector('status-changer, sa-select')!
        .tagName.toLowerCase();
    expect(kind('U-NIT')).toBe('status-changer');
    expect(kind('CRP-Q')).toBe('status-changer');
    expect(kind('U-PRO')).toBe('sa-select');

    const modal = fixture.componentInstance as unknown as { setValue(column: unknown, value: string): void; submit(): void };
    modal.setValue(SEROLOGY.parameters[0], 'Positive');
    modal.submit();
    const post = http.expectOne((req) => req.method === 'POST' && req.url.includes('/results/visit-items/'));
    expect(post.request.body.items).toEqual([{ parameterId: 'nit', value: 'Positive' }]);
  });
});
