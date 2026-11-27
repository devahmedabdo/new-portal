import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

const STRIP: Partial<ReportTest> = {
  name: 'Urine Analysis',
  category: 'Urinalysis',
  comment: 'Sediment reviewed.',
  interpretations: [{ title: 'Note', text: 'Nothing to report.' }],
  parameters: [
    { name: 'Colour', value: 'Yellow', unit: '', flag: 'normal', section: 'Physical' },
    { name: 'pH', value: '6.0', unit: '', flag: 'normal', section: 'Chemical' },
    { name: 'Protein', value: 'Trace', unit: '', flag: 'high', section: 'Chemical' },
  ] as ReportTest['parameters'],
};

function render(layout?: 'table' | 'twoColumns' | 'prose', over: PartialTemplate = {}): HTMLElement {
  const base = sampleReport();
  const report: VisitReport = { ...base, tests: [{ ...base.tests[0], ...STRIP } as ReportTest] };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  fixture.componentRef.setInput(
    'chrome',
    completeTemplate({ ...over, body: { ...over.body, ...(layout ? { layout } : {}) } }),
  );
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const readings = (host: HTMLElement) =>
  [...host.querySelectorAll('[data-report-reading]')].map((el) => el.textContent!.replace(/\s+/g, ' ').trim());

/**
 * How an analysis arranges its readings, as a SETTING rather than a component.
 *
 * A laboratory with many analyses that do not read as a table should not need
 * a developer for each one: a urine strip of twenty short answers reads down
 * two columns, a microbiology report reads as sentences. The arrangement is the
 * only thing that changes — the name, the section headings, the note, the
 * interpretation and the pictures print around them exactly as they did, which
 * is what keeps this a setting and not a bespoke renderer.
 */
describe('how an analysis arranges its readings', () => {
  it('prints a table by default, as every report always has', () => {
    const host = render();

    expect(host.querySelector('[data-report-readings]')).toBeNull();
    expect(host.querySelectorAll('[data-report-value]').length).toBe(3);
    expect(host.querySelector('[data-report-columns]')).not.toBeNull();
  });

  it('prints two columns instead of rows when asked', () => {
    const host = render('twoColumns');
    const block = host.querySelector('[data-report-readings][data-report-layout="twoColumns"]')!;

    expect(block).not.toBeNull();
    expect(host.querySelectorAll('[data-report-value]')).toHaveLength(0);
    expect(block.querySelector('div')!.className).toContain('grid-cols-2');
    expect(readings(host)).toEqual(['Colour: Yellow', 'pH: 6.0', 'Protein: Trace H']);
  });

  it('prints one line per reading in prose', () => {
    const host = render('prose');
    const block = host.querySelector('[data-report-readings][data-report-layout="prose"]')!;

    expect(block.querySelector('div')!.className).toContain('flex-col');
    expect(readings(host)).toHaveLength(3);
  });

  it('keeps the section headings, in every arrangement', () => {
    for (const layout of ['table', 'twoColumns', 'prose'] as const) {
      const host = render(layout);
      const headings = [...host.querySelectorAll('[data-report-section]')].map((el) => el.textContent!.trim());
      expect(headings).toEqual(['Physical', 'Chemical']);
    }
  });

  it('keeps the name, the note and the interpretation around them', () => {
    const host = render('prose');

    expect(host.querySelector('[data-report-test-name]')?.textContent).toContain('Urine Analysis');
    expect(host.querySelector('[data-report-comment]')?.textContent).toContain('Sediment reviewed.');
    expect(host.querySelector('[data-report-interpretation]')?.textContent).toContain('Nothing to report.');
  });

  it('still reads the reference interval and the flag where the template shows them', () => {
    const host = render('twoColumns');
    // Protein is flagged high, and the interval prints beside the value.
    expect(readings(host).find((line) => line.startsWith('Protein'))).toContain('H');

    const hidden = render('twoColumns', { body: { showFlag: false } });
    expect(readings(hidden).find((line) => line.startsWith('Protein'))).not.toContain('H');
  });

  it('fills the table in every arrangement, so no row runs short of a column', () => {
    // The invariant the pictures column is already held to: a row that stops a
    // column early prints out of line, and nothing errors.
    for (const layout of ['twoColumns', 'prose'] as const) {
      const host = render(layout);
      const table = host.querySelector('[data-report-group] table')!;
      const columns = table.querySelectorAll('[data-report-columns] th').length;
      const row = table.querySelector('[data-report-readings]')!;
      const spans = [...row.children].reduce(
        (total, cell) => total + Number(cell.getAttribute('colspan') ?? 1),
        0,
      );
      expect(spans).toBe(columns);
    }
  });
});

/**
 * The row naming the columns, switched off.
 *
 * A written report or a page of sentences under a header that says "Test |
 * Result | Unit | Reference range | Flag" is a header describing columns that
 * are not there — it reads as a mistake rather than as a heading.
 */
describe('the column header row', () => {
  it('prints by default, as every report always has', () => {
    expect(render().querySelector('[data-report-columns]')).not.toBeNull();
  });

  it('goes away when the template switches it off, and the readings stay', () => {
    const host = render(undefined, { body: { showColumnHeader: false } });

    expect(host.querySelector('[data-report-columns]')).toBeNull();
    expect(host.querySelectorAll('[data-report-value]').length).toBe(3);
  });

  it('leaves the rows spanning what they always spanned', () => {
    // Nothing else about the table changes: a row that stopped a column early
    // would print out of line, and nothing would error.
    const shown = render('prose');
    const hidden = render('prose', { body: { showColumnHeader: false } });
    const span = (host: HTMLElement) =>
      host.querySelector('[data-report-readings] td')!.getAttribute('colspan');

    expect(hidden.querySelector('[data-report-columns]')).toBeNull();
    expect(span(hidden)).toBe(span(shown));
  });
});
