import { pageNumberPlacement } from '@space/core-export';

import { PX_PER_MM, ReportPageConfig, paperSizeMm } from '../report-design.models';
import {
  REPORT_PAGE_BREAKS,
  REPORT_PDF_BREAK_AT,
  ReportNoRoomError,
  ReportPagePlan,
  ReportSheetMeasure,
  planReportPages,
} from './report-page-plan';

/**
 * The paged preview's DOM work, apart from Angular: measure a sheet laid out at
 * the page's content width, cut it (`planReportPages`), and draw each page as
 * windows onto copies of it — the head, the page's slice of the results, the
 * footer — inside a box of the paper's size.
 *
 * Plain DOM on purpose: `ReportPages` calls it whenever its hidden sheet
 * changes, and a page can be checked in a real browser without an app around it.
 */

export interface ReportPagesOptions {
  /** The template's page: paper, orientation, margins. */
  page: ReportPageConfig;
  /** Header and footer on every page (`print.repeatHeader`). */
  repeat: boolean;
  mode: 'pdf' | 'print';
  /** A printout's page-number line, `{page}` and `{pages}` in it; none when unset. */
  pageNumbers?: string;
}

/** The pages drawn; `noRoom` when the header and footer leave none for results; null when the sheet is not laid out. */
export type ReportPagesDrawn = { pages: number } | { noRoom: true } | null;

type Part = 'thead' | 'tbody' | 'tfoot';

/**
 * A sheet that fits its box is laid out at the box's width ROUNDED to a pixel,
 * so its scale is 1 give or take that rounding: drawn unscaled, its text stays
 * as crisp as the page around it.
 */
const SAME_SCALE = 0.002;

/** Draws `sheet` (`ReportSheet`'s root, laid out `paged`) into `target` as pages, replacing what was there. */
export function drawReportPages(sheet: HTMLElement | null, target: HTMLElement, options: ReportPagesOptions): ReportPagesDrawn {
  const measured = sheet ? measure(sheet, options) : null;
  // Nothing laid out — a tab not shown yet, or a test without a layout engine.
  if (!sheet || !measured) {
    target.replaceChildren();
    return null;
  }

  let plan: ReportPagePlan[];
  try {
    plan = planReportPages(measured.measure, options.mode);
  } catch (error) {
    if (!(error instanceof ReportNoRoomError)) throw error;
    target.replaceChildren();
    return { noRoom: true };
  }

  const copies: Record<Part, HTMLElement | null> = {
    thead: tableOnly(sheet, 'thead'),
    tbody: tableOnly(sheet, 'tbody'),
    tfoot: tableOnly(sheet, 'tfoot'),
  };
  const doc = target.ownerDocument;
  target.replaceChildren(...plan.map((page, index) => drawPage(doc, page, index, plan.length, measured, copies, options)));
  return { pages: plan.length };
}

/** The measure, plus what drawing needs that the planner does not. */
interface Measured {
  measure: ReportSheetMeasure;
  /** Where each part sits inside a copy holding only its own row group of the page table. */
  offsets: Record<'head' | 'body' | 'foot', number>;
  /** The content box's width, CSS px. */
  width: number;
}

/** The sheet as `planReportPages` reads it, or null when it is not laid out. */
function measure(sheet: HTMLElement, options: ReportPagesOptions): Measured | null {
  const find = (selector: string) => sheet.querySelector<HTMLElement>(selector);
  const body = find('[data-report-part="body"]');
  const head = find('[data-report-part="page-head"]');
  const foot = find('[data-report-part="footer"], [data-report-part="footer-space"]');
  if (!body || !find(':scope > table')) return null;

  const bodyBox = body.getBoundingClientRect();
  if (!bodyBox.width || !body.offsetWidth) return null;
  // Boxes come back TRANSFORMED — a dialog opening scales everything in it —
  // while the copies lay out untransformed: back to layout pixels.
  const scale = bodyBox.width / body.offsetWidth;
  const y = (element: Element, side: 'top' | 'bottom') =>
    (element.getBoundingClientRect()[side] - bodyBox.top) / scale;
  const height = (element: Element | null) => {
    const size = (element?.getBoundingClientRect().height ?? 0) / scale;
    return size > 0 ? size : null;
  };
  const bodyHeight = bodyBox.height / scale;
  const edges = (selector: string, side: 'top' | 'bottom') =>
    [...new Set(Array.from(body.querySelectorAll(selector), (node) => y(node, side)))]
      .filter((edge) => edge > 0 && edge < bodyHeight)
      .sort((a, b) => a - b);
  const part = (name: Part) => find(`:scope > table > ${name}`);
  const within = (element: Element | null, group: Element | null) =>
    element && group ? (element.getBoundingClientRect().top - group.getBoundingClientRect().top) / scale : 0;

  // Down to the last thing drawn, as the export trims its blank foot: a
  // section's own padding under it is no reason for a page of its own.
  const inked = Math.max(0, ...Array.from(body.querySelectorAll(':scope > section > *'), (node) => y(node, 'bottom')));
  const signatures = find('[data-report-signatures]');
  const { page } = options;
  const paper = paperSizeMm(page);

  return {
    width: body.offsetWidth,
    offsets: {
      head: within(head, part('thead')),
      body: within(body, part('tbody')),
      foot: within(foot, part('tfoot')),
    },
    measure: {
      mmPerPx: (paper.width - page.marginLeft - page.marginRight) / body.offsetWidth,
      room: paper.height - page.marginTop - page.marginBottom,
      head: height(head),
      foot: height(foot),
      height: inked,
      rowBreaks: edges(REPORT_PDF_BREAK_AT, 'bottom'),
      testBreaks: edges('tbody[data-report-test], section', 'bottom'),
      forced: edges(REPORT_PAGE_BREAKS, 'top'),
      tables: Array.from(body.querySelectorAll(':scope > section > table'), (node) => {
        const thead = node.querySelector(':scope > thead');
        return {
          top: y(node, 'top'),
          headBottom: thead ? y(thead, 'bottom') : y(node, 'top'),
          bottom: y(node, 'bottom'),
        };
      }),
      signatures: signatures ? { top: y(signatures, 'top'), bottom: y(signatures, 'bottom') } : null,
      repeat: options.repeat,
    },
  };
}

function drawPage(
  doc: Document,
  plan: ReportPagePlan,
  index: number,
  total: number,
  measured: Measured,
  copies: Record<Part, HTMLElement | null>,
  options: ReportPagesOptions,
): HTMLElement {
  const { measure: m, offsets, width } = measured;
  const { page } = options;
  const paper = paperSizeMm(page);

  const sheet = box(doc, {
    position: 'relative',
    flex: 'none',
    marginInline: 'auto',
    width: `${paper.width}mm`,
    height: `${paper.height}mm`,
    overflow: 'hidden',
    background: '#ffffff',
    boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1), 0 2px 4px -2px rgb(0 0 0 / 0.1)',
  });
  sheet.dataset['reportPage'] = String(index + 1);

  // The content box, where the PDF draws: from the left margin, whatever the
  // language. Laid out in the SHEET's pixels and scaled onto the paper, as the
  // PDF scales its capture to the content width: a sheet wider than its box —
  // a letterhead or a patient block that cannot shrink to a narrow template's
  // page — fits the page there, smaller, and so must here. Drawn at 1:1 it
  // spilled off the page's edge and ran its last rows under the footer, which
  // the plan (in the PDF's millimetres) had kept them clear of.
  const scale = m.mmPerPx * PX_PER_MM;
  const content = box(doc, {
    position: 'absolute',
    top: `${page.marginTop}mm`,
    left: `${page.marginLeft}mm`,
    width: `${width}px`,
    height: `${m.room / m.mmPerPx}px`,
    ...(Math.abs(scale - 1) > SAME_SCALE ? { transform: `scale(${scale})`, transformOrigin: 'top left' } : {}),
  });
  sheet.appendChild(content);

  let top = 0;
  const place = (part: Part, from: number, height: number, at: Partial<CSSStyleDeclaration>) => {
    const copy = copies[part];
    if (copy && height > 0) content.appendChild(windowOnto(doc, copy, from, height, at));
  };

  if (plan.header && m.head) {
    place('thead', offsets.head, m.head, { top: '0' });
    top += m.head;
  }
  if (plan.tableHead) {
    place('tbody', offsets.body + plan.tableHead.top, plan.tableHead.height, { top: `${top}px` });
    top += plan.tableHead.height;
  }
  if (plan.end > plan.start) {
    place('tbody', offsets.body + plan.start, plan.end - plan.start, { top: `${top}px` });
    top += plan.end - plan.start;
  }
  const footer = plan.footer && m.foot ? m.foot : 0;
  if (plan.signatures) {
    place('tbody', offsets.body + plan.signatures.top, plan.signatures.height, { bottom: `${footer}px` });
  }
  if (footer) {
    place('tfoot', offsets.foot, footer, plan.footerAtFoot ? { bottom: '0' } : { top: `${top}px` });
  }

  // A printout's page number, where `@space/core-print` has the browser draw it.
  const numbers =
    options.mode === 'print'
      ? pageNumberPlacement(options.pageNumbers, paper, {
          top: page.marginTop,
          right: page.marginRight,
          bottom: page.marginBottom,
          left: page.marginLeft,
        })
      : null;
  if (numbers) {
    const line = box(doc, {
      position: 'absolute',
      left: `${numbers.x}mm`,
      top: `${numbers.y}mm`,
      transform: 'translate(-50%, -50%)',
      fontSize: '8pt',
      color: '#555555',
      whiteSpace: 'nowrap',
    });
    line.textContent = numbers.label(index + 1, total);
    line.dataset['reportPageNumber'] = '';
    sheet.appendChild(line);
  }
  return sheet;
}

/**
 * A copy of the sheet whose page table holds only `part` — so that part sits
 * at the copy's top, and a window lays out no more than it shows.
 */
function tableOnly(sheet: HTMLElement, part: Part): HTMLElement | null {
  if (!sheet.querySelector(`:scope > table > ${part}`)) return null;
  const copy = sheet.cloneNode(true) as HTMLElement;
  copy.querySelectorAll(`:scope > table > :not(${part})`).forEach((node) => node.remove());
  copy.querySelectorAll(':scope > :not(table)').forEach((node) => node.remove());
  return copy;
}

/** `height` pixels of `copy`, from `from` down, placed at `at` in the content box. */
function windowOnto(
  doc: Document,
  copy: HTMLElement,
  from: number,
  height: number,
  at: Partial<CSSStyleDeclaration>,
): HTMLElement {
  const frame = box(doc, { position: 'absolute', left: '0', right: '0', height: `${height}px`, overflow: 'hidden', ...at });
  const inner = copy.cloneNode(true) as HTMLElement;
  inner.style.marginTop = `${-from}px`;
  frame.appendChild(inner);
  return frame;
}

function box(doc: Document, style: Partial<CSSStyleDeclaration>): HTMLElement {
  const element = doc.createElement('div');
  Object.assign(element.style, style);
  return element;
}
