import { planPdfPages } from '@space/core-export';

/**
 * Where a report's pages begin and end — for the paged preview (`ReportPages`),
 * which shows a report as the pages it becomes rather than one long sheet.
 *
 * Two ways, because a report becomes pages in two ways:
 *
 * - `pdf` is the PDF export's own planner, `planPdfPages` from
 *   `@space/core-export`, fed what it would be fed. The preview's pages ARE the
 *   file's pages, and stay so when that planner changes.
 * - `print` follows what the browser does with the same sheet: a whole analysis
 *   moves to the next page when it can (each one is `break-inside: avoid`), a
 *   table that runs onto a page repeats its own head there, and on a report of
 *   one page the signatures stand at its foot over the footer (the sheet is
 *   stretched to the page). A footer printed once follows the results on a
 *   longer report, as its row does.
 *
 * Every edge is in CSS pixels from the top of the sheet's body, laid out at the
 * width of the page's content box; page sizes are in millimetres.
 */

/**
 * Where the PDF may end a page: between any two rows, but never straight after
 * a test's name or a section heading — those would sit alone at the foot of a
 * page.
 *
 * An analysis with PICTURES breaks only at its own end: its pictures sit in one
 * cell spanning its rows, and a page ending between two of them would cut the
 * photograph in half. The whole analysis moves to the next page instead.
 *
 * The PDF export (`reportPdfOptions`) and the paged preview read the same one,
 * so the preview ends its pages where the file does.
 */
export const REPORT_PDF_BREAK_AT =
  'tbody:not([data-report-pictures]) > tr:not([data-keep-with-next]), tbody[data-report-pictures], section';
/** A test whose template takes a full page starts one; the sheet marks where. */
export const REPORT_PAGE_BREAKS = '[data-page-break]';

/** What `ReportPages` measured on the sheet. */
export interface ReportSheetMeasure {
  /** Millimetres per CSS pixel: the content box's width over the sheet's. */
  mmPerPx: number;
  /** The page's height inside its top and bottom margins, mm. */
  room: number;
  /** The head every page repeats — the letterhead's header and the patient block; null when nothing is drawn. */
  head: number | null;
  /** The footer, or the blank room kept for one; null when there is none. */
  foot: number | null;
  /** How far down the body anything is drawn. */
  height: number;
  /** Bottom edges the PDF may end a page at: rows, analyses with pictures, sections. */
  rowBreaks: number[];
  /** Bottom edges of whole analyses and sections — where a printout ends a page when one fits. */
  testBreaks: number[];
  /** Top edges of the analyses that start a page. */
  forced: number[];
  /** The results tables: their head (heading and columns), and where each ends. */
  tables: { top: number; headBottom: number; bottom: number }[];
  /** The signatures and stamp after the last analysis; null when none prints there. */
  signatures: { top: number; bottom: number } | null;
  /** The header and footer on every page, or the header on the first and the footer on the last. */
  repeat: boolean;
}

/** One page: body `start` to `end`, and what is drawn around it. */
export interface ReportPagePlan {
  start: number;
  end: number;
  header: boolean;
  footer: boolean;
  /** The footer at the page's foot; false — straight under the results (a once-only footer on a printout of pages). */
  footerAtFoot: boolean;
  /** A table's head, repeated over the rows the table carries onto this page (print). */
  tableHead: { top: number; height: number } | null;
  /** The signatures, drawn at the foot of the results' room rather than after them (a one-page printout). */
  signatures: { top: number; height: number } | null;
}

/** As the PDF export: less body room than this per page means the header and footer have eaten the page. */
const MIN_BODY_MM = 20;
/** Under half a pixel apart is the same edge. */
const EDGE = 0.5;

export class ReportNoRoomError extends Error {
  constructor() {
    super('The header and footer leave no room for the body on the page.');
  }
}

export function planReportPages(measure: ReportSheetMeasure, mode: 'pdf' | 'print'): ReportPagePlan[] {
  const { head, foot, mmPerPx, room, repeat } = measure;
  if (room - (head ?? 0) * mmPerPx - (repeat ? (foot ?? 0) * mmPerPx : 0) < MIN_BODY_MM) {
    throw new ReportNoRoomError();
  }

  // Nothing in the body: one page, with whatever the page carries.
  if (measure.height <= 0) {
    return [page({ start: 0, end: 0, header: head !== null, footer: foot !== null })];
  }
  return mode === 'pdf' ? pdfPages(measure) : printedPages(measure);
}

function page(plan: Pick<ReportPagePlan, 'start' | 'end' | 'header' | 'footer'> & Partial<ReportPagePlan>): ReportPagePlan {
  return { footerAtFoot: true, tableHead: null, signatures: null, ...plan };
}

function pdfPages(measure: ReportSheetMeasure): ReportPagePlan[] {
  const { head, foot, mmPerPx } = measure;
  return planPdfPages({
    height: measure.height,
    mmPerPx,
    room: measure.room,
    header: head === null ? null : head * mmPerPx,
    footer: foot === null ? null : foot * mmPerPx,
    repeat: measure.repeat,
    breaks: measure.rowBreaks,
    forced: measure.forced,
  }).map((plan) => page(plan));
}

function printedPages(measure: ReportSheetMeasure): ReportPagePlan[] {
  const { height, head, foot, repeat } = measure;
  const roomPx = measure.room / measure.mmPerPx;
  const forced = measure.forced.filter((edge) => edge > 0 && edge < height);
  const pages: ReportPagePlan[] = [];
  let offset = 0;
  let footerPlaced = false;

  while (offset < height) {
    const header = head !== null && (repeat || pages.length === 0);
    const tableHead = continuedTable(measure.tables, offset);
    const roomWithoutFooter = roomPx - (header ? head! : 0) - (tableHead?.height ?? 0);
    const lastPage = !forced.some((edge) => edge > offset);
    const footer = foot !== null && (repeat || (lastPage && height - offset <= roomWithoutFooter - foot));
    const room = Math.max(1, Math.floor(footer ? roomWithoutFooter - foot! : roomWithoutFooter));

    const end = printedPageEnd(offset, room, height, measure.testBreaks, measure.rowBreaks, forced);
    pages.push(page({ start: offset, end, header, footer, tableHead }));
    footerPlaced ||= footer;
    offset = end;
  }
  if (foot !== null && !footerPlaced) pages.push(page({ start: height, end: height, header: false, footer: true }));

  if (pages.length === 1) {
    // Stretched to the page, a one-page printout puts the signatures' row at
    // its foot, over the footer, and the results keep the room above.
    const signatures = measure.signatures;
    if (signatures) {
      pages[0] = { ...pages[0], end: signatures.top, signatures: { top: signatures.top, height: signatures.bottom - signatures.top } };
    }
    return pages;
  }
  // A footer printed once is a row after the results: on a report of pages it
  // follows them, wherever they stop.
  return repeat ? pages : pages.map((plan) => ({ ...plan, footerAtFoot: false }));
}

/**
 * The table a page starting at `offset` is in the middle of — past its head,
 * before its end — whose head a printout draws again at the top of the page.
 */
function continuedTable(tables: ReportSheetMeasure['tables'], offset: number): ReportPagePlan['tableHead'] {
  const table = tables.find(
    (candidate) =>
      candidate.headBottom - candidate.top > 0 &&
      offset > candidate.headBottom + EDGE &&
      offset < candidate.bottom - EDGE,
  );
  return table ? { top: table.top, height: table.headBottom - table.top } : null;
}

/**
 * Where a printed page starting at `offset` ends, given `room` pixels of body:
 * at the first forced break inside it; otherwise after the last whole analysis
 * that fits, however empty that leaves the page; failing that — an analysis
 * taller than the room — after its last row that fits.
 */
export function printedPageEnd(
  offset: number,
  room: number,
  height: number,
  tests: number[],
  rows: number[],
  forced: number[],
): number {
  const full = Math.min(height, offset + room);
  const forcedHere = forced.find((edge) => edge > offset + EDGE && edge < full);
  if (forcedHere !== undefined) return forcedHere;
  if (full >= height) return full;
  return lastWithin(tests, offset, full) ?? lastWithin(rows, offset, full) ?? full;
}

/** The last edge past `after` and at most `atMost`. */
function lastWithin(edges: number[], after: number, atMost: number): number | null {
  for (let i = edges.length - 1; i >= 0; i--) {
    if (edges[i] <= atMost) return edges[i] > after + EDGE ? edges[i] : null;
  }
  return null;
}
