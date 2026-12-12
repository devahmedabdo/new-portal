import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { PartialTemplate, completeTemplate } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportPages } from './report-pages';

/**
 * The paged preview, put together from a sheet of known size.
 *
 * jsdom lays nothing out, so the boxes are given: the head 200 px, the body
 * 1500 px (its one table 1476 px, under a 40 px head), the footer 80 px, all
 * 718 px wide — the content box of an A4 inside 10 mm margins. That is about
 * 0.265 mm a pixel, which leaves 766 px of results on a page.
 */
const WIDTH = 718;
/** How wide the sheet lays out — its box's width, unless something in it cannot shrink to that. */
let sheetWidth = WIDTH;
const rect = (top: number, height: number) =>
  ({ top, bottom: top + height, height, width: sheetWidth, left: 0, right: sheetWidth, x: 0, y: top }) as DOMRect;
const SHEET = 'lab-report-sheet > div > table';

function boxOf(element: Element): DOMRect {
  if (!element.closest('lab-report-sheet')) return rect(0, 0);
  if (element.matches('[data-report-part="page-head"], ' + `${SHEET} > thead`)) return rect(100, 200);
  if (element.matches('[data-report-part="body"], ' + `${SHEET} > tbody`)) return rect(300, 1500);
  if (element.matches('[data-report-part="footer"], ' + `${SHEET} > tfoot`)) return rect(1800, 80);
  if (element.matches('[data-report-part="body"] > section > table > thead')) return rect(312, 40);
  if (element.matches('[data-report-part="body"] > section > table')) return rect(312, 1476);
  if (element.matches('[data-report-part="body"] > section')) return rect(300, 1500);
  return rect(300, 0);
}

const original = {
  box: HTMLElement.prototype.getBoundingClientRect,
  width: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth')!,
};

beforeEach(() => {
  sheetWidth = WIDTH;
  HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement) {
    return boxOf(this);
  };
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
    configurable: true,
    get(this: HTMLElement) {
      return this.closest('lab-report-sheet') ? sheetWidth : 0;
    },
  });
});

afterEach(() => {
  HTMLElement.prototype.getBoundingClientRect = original.box;
  Object.defineProperty(HTMLElement.prototype, 'offsetWidth', original.width);
});

async function render(mode: 'pdf' | 'print', template?: PartialTemplate) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
  const fixture = TestBed.createComponent(ReportPages);
  fixture.componentRef.setInput('report', sampleReport());
  fixture.componentRef.setInput('mode', mode);
  if (template) fixture.componentRef.setInput('chrome', completeTemplate(template));
  fixture.detectChanges();
  await fixture.whenStable();
  // The pages are cut a frame after the sheet renders.
  await new Promise((resolve) => setTimeout(resolve, 50));
  const host = fixture.nativeElement as HTMLElement;
  return {
    component: fixture.componentInstance,
    pages: Array.from(host.querySelectorAll<HTMLElement>('[data-report-page]')),
  };
}

/** The windows on a page, top to bottom as placed: what each shows, where, and how much. */
function windows(page: HTMLElement) {
  const content = page.firstElementChild as HTMLElement;
  return Array.from(content.children as HTMLCollectionOf<HTMLElement>).map((frame) => {
    const copy = frame.firstElementChild as HTMLElement;
    const part = copy.querySelector(':scope > table > *')!.tagName.toLowerCase();
    return { part, height: frame.style.height, top: frame.style.top, bottom: frame.style.bottom, from: copy.style.marginTop };
  });
}

describe('the report as its pages', () => {
  it('draws each page at the paper size, its header at the top and its footer at the foot', async () => {
    const { pages, component } = await render('pdf');

    expect(pages).toHaveLength(2);
    expect(component.pageCount()).toBe(2);
    for (const page of pages) {
      expect(page.style.width).toBe('210mm');
      expect(page.style.height).toBe('297mm');
      // A sheet that fits its box is drawn as it is, unscaled.
      expect((page.firstElementChild as HTMLElement).style.transform).toBe('');
    }

    const [first, second] = pages.map(windows);
    expect(first).toEqual([
      { part: 'thead', height: '200px', top: '0px', bottom: '', from: '0px' },
      { part: 'tbody', height: '766px', top: '200px', bottom: '', from: '0px' },
      { part: 'tfoot', height: '80px', top: '', bottom: '0px', from: '0px' },
    ]);
    // The second page carries on where the first stopped, under the same header.
    expect(second[0]).toEqual(first[0]);
    expect(second[1]).toEqual({ part: 'tbody', height: '722px', top: '200px', bottom: '', from: '-766px' });
    expect(second[2]).toEqual(first[2]);
  });

  it('scales a sheet wider than its box onto the page, as the PDF does — nothing off the edge, nothing under the footer', async () => {
    // A letterhead or patient block that cannot shrink to the box: 828 px where 718 fit.
    // Drawn 1:1 (2026-12-11), the page lost its right side and its last rows went under the footer.
    sheetWidth = 828;
    const { pages } = await render('pdf');
    const mmPerPx = 190 / 828;

    expect(pages.length).toBeGreaterThan(0);
    for (const page of pages) {
      const content = page.firstElementChild as HTMLElement;
      expect(content.style.width).toBe('828px');
      expect(content.style.transform).toBe(`scale(${mmPerPx * (96 / 25.4)})`);
      expect(content.style.transformOrigin).toBe('top left');
      // The page's 277 mm of room, in the sheet's pixels.
      const room = parseFloat(content.style.height);
      expect(content.style.height.endsWith('px')).toBe(true);
      expect(room).toBeCloseTo(277 / mmPerPx, 3);
      // The head, the results and the footer share that room without overlapping.
      const used = windows(page).reduce((sum, window) => sum + parseFloat(window.height), 0);
      expect(used).toBeLessThanOrEqual(room);
    }
  });

  it('copies only its own part into each window', async () => {
    const [page] = (await render('pdf')).pages;
    const [head, body, foot] = Array.from((page.firstElementChild as HTMLElement).children);

    expect(head.querySelector('[data-report-part="page-head"]')).not.toBeNull();
    expect(head.querySelector('[data-report-part="body"]')).toBeNull();
    expect(body.querySelector('[data-report-part="body"]')).not.toBeNull();
    expect(body.querySelector('[data-report-part="footer"]')).toBeNull();
    expect(foot.querySelector('[data-report-part="footer"]')).not.toBeNull();
    expect(foot.querySelector('[data-report-part="page-head"]')).toBeNull();
  });

  it('numbers the printed pages in the bottom margin, and repeats a table head on the page it runs onto', async () => {
    const { pages } = await render('print', { print: { showPageNumbers: true } });

    expect(pages).toHaveLength(2);
    expect(pages.map((page) => page.querySelector('[data-report-page-number]')?.textContent)).toEqual([
      'Page 1 of 2',
      'Page 2 of 2',
    ]);
    const second = windows(pages[1]);
    // Head, the table's own head again (40 px, from the table's top at 12 px), the rest, the footer.
    expect(second.map((window) => window.part)).toEqual(['thead', 'tbody', 'tbody', 'tfoot']);
    expect(second[1]).toEqual({ part: 'tbody', height: '40px', top: '200px', bottom: '', from: '-12px' });
    expect(second[2].top).toBe('240px');
  });

  it('numbers no page of the PDF, as the export does not', async () => {
    const { pages } = await render('pdf', { print: { showPageNumbers: true } });
    expect(pages.some((page) => page.querySelector('[data-report-page-number]'))).toBe(false);
  });
});
