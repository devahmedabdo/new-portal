import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormArray, FormGroup, NonNullableFormBuilder } from '@angular/forms';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { LetterheadDesigner } from './letterhead-designer';
import { letterheadGroup, letterheadRows } from './letterhead-form';
import { letterheadPreset } from './letterhead-presets';
import { Letterhead, LetterheadColumn } from '../report-design.models';

class EchoLoader implements TranslocoLoader {
  getTranslation() {
    return of({} as Translation);
  }
}

/** One header row: a logo and a line on the left, the lab's name in the middle, nothing on the right. */
function letterhead(): Letterhead {
  const base = letterheadPreset('minimal');
  return {
    ...base,
    header: {
      ...base.header,
      rows: [
        {
          start: [
            { type: 'logo', height: 60 },
            { type: 'divider', height: 1 },
          ],
          center: [{ type: 'labField', field: 'name' }],
          end: [],
          startAlign: 'start',
          centerAlign: 'center',
          endAlign: 'end',
          divider: false,
        },
      ],
    },
  };
}

type Designer = {
  dropElement(event: unknown): void;
  dropRow(part: 'header' | 'footer', event: unknown): void;
};

function render() {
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
  const group = letterheadGroup(TestBed.inject(NonNullableFormBuilder), letterhead());
  const fixture = TestBed.createComponent(LetterheadDesigner);
  fixture.componentRef.setInput('group', group);
  fixture.detectChanges();

  // Both blocks are in the DOM now; the header is the one under test.
  const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-letterhead-part="header"]')!;
  const row = letterheadRows(group, 'header').at(0);
  const types = (column: LetterheadColumn) =>
    (row.get(column) as FormArray<FormGroup>).controls.map((element) => element.get('type')?.value);
  const column = (name: LetterheadColumn) => host.querySelector<HTMLElement>(`[data-letterhead-column="${name}"]`)!;
  const page = fixture.nativeElement as HTMLElement;
  return { fixture, host, page, group, row, types, column, designer: fixture.componentInstance as unknown as Designer };
}

/** A second header row, so there is something to reorder. */
function twoRows(): Letterhead {
  const one = letterhead();
  return {
    ...one,
    header: {
      ...one.header,
      rows: [
        one.header.rows[0],
        { start: [], center: [{ type: 'text', html: 'second' }], end: [], startAlign: 'start', centerAlign: 'center', endAlign: 'end', divider: false },
      ],
    },
  };
}

describe('the letterhead designer', () => {
  it('frames each element in a fieldset whose legend holds its name, its handle and its delete', () => {
    const { host } = render();
    const elements = [...host.querySelectorAll('[data-letterhead-element]')];

    expect(elements).toHaveLength(3);
    for (const element of elements) {
      expect(element.tagName).toBe('FIELDSET');
      const legend = element.querySelector(':scope > legend[data-element-legend]')!;
      expect(legend).not.toBeNull();
      expect(legend.classList).toContain('flex');
      expect(legend.classList).toContain('items-center');
      expect(legend.querySelector('[data-element-handle]')).not.toBeNull();
      expect(legend.querySelector('[data-element-remove]')).not.toBeNull();
    }
    // Reordering is dragged now: no arrow buttons on an element.
    expect(host.querySelectorAll('[data-letterhead-element] sa-btn[icon="arrow-up"]')).toHaveLength(0);
  });

  it('removes an element from the delete in its legend', () => {
    const { fixture, host, types } = render();
    host.querySelector<HTMLElement>('[data-letterhead-column="start"] [data-element-remove] button')!.click();
    fixture.detectChanges();
    expect(types('start')).toEqual(['divider']);
  });

  it('moves an element with the arrow keys on its handle', () => {
    const { fixture, column, types, group } = render();
    const handles = () => [...column('start').querySelectorAll<HTMLElement>('[data-element-handle]')];

    handles()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
    fixture.detectChanges();
    expect(types('start')).toEqual(['divider', 'logo']);
    expect(group.dirty).toBe(true);

    // Already last: ArrowDown on the last one changes nothing.
    handles()[1].dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
    fixture.detectChanges();
    expect(types('start')).toEqual(['divider', 'logo']);
  });

  it('reorders on a drop within a column, and moves the element on a drop onto another column', () => {
    const { designer, row, types } = render();
    const list = (column: LetterheadColumn) => ({ data: { row, column } });

    designer.dropElement({ previousContainer: list('start'), container: list('start'), previousIndex: 0, currentIndex: 1 });
    expect(types('start')).toEqual(['divider', 'logo']);

    designer.dropElement({ previousContainer: list('start'), container: list('end'), previousIndex: 1, currentIndex: 0 });
    expect(types('start')).toEqual(['divider']);
    expect(types('end')).toEqual(['logo']);

    designer.dropElement({ previousContainer: list('center'), container: list('end'), previousIndex: 0, currentIndex: 1 });
    expect(types('center')).toEqual([]);
    expect(types('end')).toEqual(['logo', 'labField']);
  });

  it('keeps both blocks built and only shows the one being edited', () => {
    const { fixture, page } = render();
    const block = (part: 'header' | 'footer') =>
      page.querySelector<HTMLElement>(`[data-letterhead-part="${part}"]`)!;

    expect(block('header').style.display).toBe('');
    expect(block('footer').style.display).toBe('none');
    // The footer's rows are already built — switching only changes what is shown.
    expect(block('footer').querySelectorAll('[data-letterhead-row]').length).toBeGreaterThan(0);

    page.querySelector<HTMLElement>('sa-btn[data-part="footer"] button')!.click();
    fixture.detectChanges();
    expect(block('footer').style.display).toBe('');
    expect(block('header').style.display).toBe('none');
  });

  it('folds a row away and back, without touching the letterhead', () => {
    const { fixture, host, group } = render();
    const body = () => host.querySelector<HTMLElement>('[data-row-body]')!;
    const toggle = () => {
      host.querySelector<HTMLButtonElement>('[data-row-toggle]')!.click();
      fixture.detectChanges();
    };

    // Rows start open.
    expect(body().style.display).toBe('');
    expect(host.querySelector('[data-row-toggle]')!.getAttribute('aria-expanded')).toBe('true');

    toggle();
    expect(body().style.display).toBe('none');
    expect(host.querySelector('[data-row-toggle]')!.getAttribute('aria-expanded')).toBe('false');
    expect(group.dirty).toBe(false);

    toggle();
    expect(body().style.display).toBe('');
  });

  it('reorders rows by drag, and by the arrow keys on the row handle', () => {
    TestBed.resetTestingModule();
    const fixture = (() => {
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
      const group = letterheadGroup(TestBed.inject(NonNullableFormBuilder), twoRows());
      const created = TestBed.createComponent(LetterheadDesigner);
      created.componentRef.setInput('group', group);
      created.detectChanges();
      return { created, group };
    })();
    const { created, group } = fixture;
    const host = (created.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-letterhead-part="header"]')!;
    const first = () => letterheadRows(group, 'header').at(0).get('center') as FormArray<FormGroup>;

    // The second row is the one with text in the middle.
    expect(first().length).toBe(1);
    expect(first().at(0).get('type')?.value).toBe('labField');

    (created.componentInstance as unknown as Designer).dropRow('header', { previousIndex: 0, currentIndex: 1 });
    created.detectChanges();
    expect(first().at(0).get('type')?.value).toBe('text');

    host.querySelectorAll<HTMLElement>('[data-row-handle]')[1].dispatchEvent(
      new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }),
    );
    created.detectChanges();
    expect(first().at(0).get('type')?.value).toBe('labField');
    // Rows move by dragging now: no arrow buttons in a row's header.
    expect(host.querySelectorAll('[data-letterhead-row] sa-btn[icon="arrow-up"]')).toHaveLength(0);
  });

  it('organises each row as tabs: its settings, then Left, Middle and Right', () => {
    // The owner, 2026-12-02: a tab for the row's settings and one for each column.
    const { host } = render();
    const row = host.querySelector<HTMLElement>('[data-letterhead-row]')!;
    const labels = [...row.querySelectorAll('[data-row-tabs] .tabs-nav-container button')].map((b) => b.textContent?.trim() ?? '');

    expect(labels).toHaveLength(4);
    expect(labels[0]).toContain('reportDesign.rows.settings');
    expect(labels[1]).toContain('reportDesign.columns.start');
    expect(labels[2]).toContain('reportDesign.columns.center');
    expect(labels[3]).toContain('reportDesign.columns.end');
    // Each column's tab counts its elements: two on the left, one in the middle, none on the right.
    expect(labels[1]).toContain('2');
    expect(labels[2]).toContain('1');

    // Every pane is built — the row's own settings and each column with its alignment and its elements.
    expect(row.querySelector('[data-row-settings] sa-selection')).not.toBeNull();
    for (const name of ['start', 'center', 'end'] as const) {
      const pane = row.querySelector<HTMLElement>(`[data-letterhead-column="${name}"]`)!;
      expect(pane).not.toBeNull();
      expect(pane.querySelector('[data-column-align]')).not.toBeNull();
      expect(pane.querySelector('[data-element-add]')).not.toBeNull();
    }
    expect(row.querySelectorAll('[data-letterhead-column="start"] [data-letterhead-element]')).toHaveLength(2);
  });

  it('moves an element to another column from its own menu', () => {
    const { fixture, types, group } = render();
    const designer = fixture.componentInstance as unknown as {
      moveToColumn(row: FormGroup, from: LetterheadColumn, index: number, to: LetterheadColumn): void;
    };
    const row = letterheadRows(group, 'header').at(0);

    designer.moveToColumn(row, 'start', 0, 'end');
    fixture.detectChanges();
    expect(types('start')).toEqual(['divider']);
    expect(types('end')).toEqual(['logo']);
    expect(group.dirty).toBe(true);

    // Every element offers the two OTHER columns.
    const host = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('[data-letterhead-part="header"]')!;
    expect(host.querySelectorAll('[data-letterhead-element] [data-element-move]')).toHaveLength(3);
  });
});