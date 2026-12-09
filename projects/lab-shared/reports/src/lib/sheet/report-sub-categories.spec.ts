import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, ReportTest, VisitReport, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

/**
 * The line under a reading row. The row's CELLS draw it, from the row's
 * `--row-line` (2026-12-09: on the row, the PDF drew it across the pictures
 * column) — read here as the border it makes.
 */
function rowLine(row: HTMLElement): CSSStyleDeclaration {
  const probe = document.createElement('div');
  const line = row.style.getPropertyValue('--row-line');
  if (line && line !== 'none') probe.style.borderBottom = line;
  return probe.style;
}


/**
 * A category may hold groups — Chemistry over Liver function and Kidney
 * function — and the report prints ONE table for Chemistry with a heading
 * inside it for each group. Two tables would put the same department in two
 * places and repeat its column header.
 */
function test(name: string, subCategory?: string): ReportTest {
  return {
    name,
    category: 'Chemistry',
    subCategory: subCategory ?? null,
    sampleType: 'blood',
    isAmended: false,
    template: null,
    parameters: [
      { name, value: '1.0', unit: 'U/L', flag: 'normal' },
      { name: `${name} 2`, value: '2.0', unit: 'U/L', flag: 'normal' },
    ],
  } as ReportTest;
}

function render(tests: ReportTest[], template?: PartialTemplate): HTMLElement {
  const report: VisitReport = { ...sampleReport(), tests };

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', report);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const headings = (host: HTMLElement) =>
  Array.from(host.querySelectorAll('[data-report-subcategory]')).map((row) =>
    row.textContent!.trim(),
  );

describe('groups inside a category', () => {
  it('prints one table for the category, with a heading per group', () => {
    const host = render([
      test('ALT', 'Liver function'),
      test('AST', 'Liver function'),
      test('Creatinine', 'Kidney function'),
    ]);

    // One results table — the page itself is a table too, so count the groups.
    expect(host.querySelectorAll('[data-report-group]')).toHaveLength(1);
    expect(host.querySelector('[data-report-category]')!.textContent).toContain('Chemistry');
    expect(headings(host)).toEqual(['Liver function', 'Kidney function']);
  });

  it('prints a group’s heading once, however many tests it holds', () => {
    const host = render([test('ALT', 'Liver function'), test('AST', 'Liver function')]);
    expect(headings(host)).toEqual(['Liver function']);
  });

  it('prints nothing extra for a category with no groups', () => {
    // Which is every report printed before this existed.
    const host = render([test('Glucose'), test('Urea')]);
    expect(headings(host)).toHaveLength(0);
  });

  it('keeps a heading with the test under it, never alone at a page end', () => {
    const host = render([test('ALT', 'Liver function')]);
    const heading = host.querySelector('[data-report-subcategory]')!;

    // Inside the test's own row group, which is what `break-inside-avoid` covers.
    expect(heading.closest('tbody')!.matches('[data-report-test]')).toBe(true);
    expect(heading.closest('tbody')!.classList.contains('break-inside-avoid')).toBe(true);
    // And the PDF export is told the same thing.
    expect(heading.hasAttribute('data-keep-with-next')).toBe(true);
  });

  it('takes its size, colour and line from the template', () => {
    const host = render([test('ALT', 'Liver function')], {
      body: {
        subCategoryFontSize: 15,
        subCategoryColor: '#123456',
        subCategoryBorderWidth: 2,
        subCategoryBorderStyle: 'dashed',
        subCategoryBorderColor: '#ff0000',
      },
    });

    const style = host.querySelector('[data-report-subcategory] td')!.getAttribute('style') ?? '';
    expect(style).toContain('font-size: 15px');
    expect(style).toContain('rgb(18, 52, 86)');
    expect(style).toContain('2px');
    expect(style).toContain('dashed');
  });

  it('draws no line under it by default', () => {
    // The category's own heading already draws one just above.
    const host = render([test('ALT', 'Liver function')]);
    const style = host.querySelector('[data-report-subcategory] td')!.getAttribute('style') ?? '';
    expect(style).not.toContain('border-bottom');
  });
});

describe('the line after the last analysis of each sub-category', () => {
  // The bottom line of each analysis, as its last reading row draws it.
  const lastLines = (host: HTMLElement) =>
    Array.from(host.querySelectorAll<HTMLElement>('tbody[data-report-test]')).map((block) => {
      const rows = block.querySelectorAll<HTMLElement>('tr[data-report-value]');
      return rowLine(rows[rows.length - 1]).borderBottomStyle || 'none';
    });

  it('is left off wherever the next heading follows, and at the end of the table', () => {
    const host = render(
      [test('ALT', 'Liver function'), test('AST', 'Liver function'), test('Urea', 'Kidney function'), test('Creatinine', 'Kidney function')],
      { body: { rowBorder: true } },
    );

    // ALT is separated from AST; AST ends "Liver function", Creatinine ends the table.
    expect(lastLines(host)).toEqual(['solid', 'none', 'solid', 'none']);
  });

  it('still separates analyses inside one sub-category', () => {
    const host = render([test('ALT', 'Liver function'), test('AST', 'Liver function')], { body: { rowBorder: true } });
    expect(lastLines(host)).toEqual(['solid', 'none']);
  });
});
