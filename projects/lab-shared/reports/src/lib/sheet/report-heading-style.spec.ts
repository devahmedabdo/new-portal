import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { PartialTemplate, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';

function render(template?: PartialTemplate): HTMLElement {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportSheet);
  fixture.componentRef.setInput('report', sampleReport());
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  return fixture.nativeElement as HTMLElement;
}

const styleOf = (host: HTMLElement, selector: string) =>
  (host.querySelector(selector)?.getAttribute('style') ?? '').replace(/\s+/g, ' ');

/**
 * Italics and an underline on the three headings a report carries: the category
 * over a table, the analysis's own name, and the headings inside it.
 *
 * Three settings and not one, because a laboratory underlines the category and
 * italicises nothing — the same reason their sizes and colours are already
 * apart. Nothing is written where nothing was asked for, so an untouched
 * template prints exactly as it always did.
 */
describe('a heading’s italics and underline', () => {
  it('writes neither on a template that asks for neither', () => {
    const host = render();

    for (const selector of ['[data-report-category] th', '[data-report-test-name] .font-semibold', '[data-report-section] td']) {
      expect(styleOf(host, selector)).not.toContain('italic');
      expect(styleOf(host, selector)).not.toContain('underline');
    }
  });

  it('italicises and underlines the category over its table', () => {
    const host = render({ body: { categoryNameItalic: true, categoryNameUnderline: true } });
    const style = styleOf(host, '[data-report-category] th');

    expect(style).toContain('font-style: italic');
    expect(style).toContain('text-decoration: underline');
    // And the colour the same heading already had is still written.
    expect(style).toContain('color:');
  });

  it('italicises the analysis’s own name, and leaves the category alone', () => {
    const host = render({ body: { testNameItalic: true } });

    expect(styleOf(host, '[data-report-test-name] .font-semibold')).toContain('font-style: italic');
    expect(styleOf(host, '[data-report-category] th')).not.toContain('italic');
  });

  it('underlines the headings inside an analysis', () => {
    const host = render({ body: { sectionUnderline: true } });

    expect(styleOf(host, '[data-report-section] td')).toContain('text-decoration: underline');
    expect(styleOf(host, '[data-report-section] td')).not.toContain('italic');
  });

  it('takes the analysis’s own styling where the table is headed by the analysis', () => {
    // Then that heading IS the name, and the name row below is dropped — so it
    // has to read the name's settings, not the category's.
    const host = render({
      body: { tableHeading: 'test', testNameItalic: true, categoryNameUnderline: true },
    });
    const style = styleOf(host, '[data-report-category] th');

    expect(style).toContain('font-style: italic');
    expect(style).not.toContain('underline');
  });
});

/**
 * A reading sits IN from the edge of its table.
 *
 * The headings — the category, the analysis, a section — stay flush, so the
 * indent is what tells them apart at a glance on a page of forty rows. The
 * column header moves with its column, or the heading of a column would not sit
 * over its own values.
 */
describe('where a value row starts', () => {
  it('indents every reading, and the column header with it', () => {
    const host = render();
    const classes = (selector: string) => host.querySelector(selector)?.className ?? '';

    expect(classes('[data-report-value] [data-report-label]')).toContain('ps-6');
    expect(classes('[data-report-columns] th')).toContain('ps-6');
  });

  it('leaves the headings flush with the table', () => {
    const host = render();

    expect(host.querySelector('[data-report-section] td')?.className).not.toContain('ps-6');
    expect(host.querySelector('[data-report-test-name] td')?.className).not.toContain('ps-6');
  });
});

describe('the category heading’s size and weight', () => {
  const heading = (host: HTMLElement) => host.querySelector('[data-report-category] th') as HTMLElement;

  it('prints exactly as it always did on a template that sets neither — no size of its own, bold', () => {
    // The heading once bound 1.2em and 0px to the same property, and the second
    // cleared the first: it has always printed at the table's own size. An
    // untouched template must keep printing it so.
    const th = heading(render());
    expect(styleOf(render(), '[data-report-category] th')).not.toContain('font-size');
    expect(th.classList.contains('font-bold')).toBe(true);
  });

  it('takes the size the template sets, in pixels', () => {
    const host = render({ body: { categoryNameFontSize: 18 } });
    expect(styleOf(host, '[data-report-category] th')).toContain('font-size: 18px');
  });

  it('prints at normal weight once bold is switched off', () => {
    const th = heading(render({ body: { categoryNameBold: false } }));
    expect(th.classList.contains('font-bold')).toBe(false);
    expect(th.classList.contains('font-normal')).toBe(true);
  });
});
