import { DatePipe, NgComponentOutlet, NgTemplateOutlet } from '@angular/common';
import { ReportTrend, reportTrends } from './report-trend';
import { ReportHistogramView } from './histogram/report-histogram';
import { ReportTrendChart } from './trend-chart/report-trend-chart';
import { ChangeDetectionStrategy, Component, Type, computed, inject, input } from '@angular/core';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';

import { LetterheadBlockView } from '../letterhead/letterhead-block';
import { ageOnVisit } from './patient-age';
import { ReportPatientBlock } from './patient-block/report-patient-block';
import { fillReportContent } from './report-content';
import { cleanReportHtml } from './report-html';
import {
  CULTURE_WORDS,
  PRELIMINARY_WORDS,
  SUSCEPTIBILITY_INK,
  SUSCEPTIBILITY_MARK,
  SUSCEPTIBILITY_WASH,
  antibiogram,
  cultureIsolates,
  culturePanel,
  hasMic,
  preliminaryText,
} from './report-culture';
import { REPORT_TEST_RENDERERS, ReportTestRendererInputs, rendererFor } from './report-test-renderer';
import {
  LABELS,
  SAMPLE_TYPE,
  FLAG_LETTERS,
  FLAG_WORDS,
  FLAG_COLOUR,
  FONTS,
  DATE_FORMATS,
  isCritical,
  sexWord,
} from './report-dictionary';
import {
  Letterhead,
  ReportBodyConfig,
  ReportLab,
  ReportLanguage,
  ReportAlign,
  ReportBodyLayout,
  ReportHistogram,
  ReportImage,
  ReportPreviousResult,
  ReportParameter,
  ReportTemplateConfig,
  ReportTest,
  VisitReport,
  completeLetterhead,
  completeTemplate,
  pageMarginCss,
  paperSizeMm,
  referenceInline,
  referenceLines,
  signingElementsOf,
} from '../report-design.models';

/**
 * screen — everything, for reading;
 * print  — the template's print settings apply: on the lab's own paper the
 *          header and footer can be hidden and their space kept blank;
 * pdf    — everything, because a PDF is never on the lab's paper.
 */
export type ReportSheetMode = 'screen' | 'print' | 'pdf';

/**
 * One results table: consecutive tests of one category that print with the
 * same columns. A category splits into two tables only where it must — a test
 * that takes a page of its own, or a template that shows other columns.
 */
interface ReportGroup {
  category: string | null;
  /** Its heading prints: the category changed, or the table starts a page. */
  heading: boolean;
  newPage: boolean;
  /** The first test's table settings — the columns and colours every test in it shares. */
  body: ReportBodyConfig;
  tests: ReportTest[];
}

/** Whether two tests' tables can be one: the same columns, under the same header. */
function sameTable(a: ReportBodyConfig, b: ReportBodyConfig): boolean {
  return (
    a.showUnit === b.showUnit &&
    a.showReferenceRange === b.showReferenceRange &&
    a.showFlag === b.showFlag &&
    // A written analysis, or one with no column header, does not share a table
    // with an ordinary one: the header over it would be describing somebody
    // else's columns.
    a.layout === b.layout &&
    a.showColumnHeader === b.showColumnHeader &&
    a.headerBgColor === b.headerBgColor &&
    a.headerTextColor === b.headerTextColor &&
    a.categoryNameColor === b.categoryNameColor &&
    a.categoryNameFontSize === b.categoryNameFontSize &&
    a.categoryNameBold === b.categoryNameBold &&
    a.headerGap === b.headerGap
  );
}

/**
 * One result report — the page itself, with no screen controls.
 *
 * Rendered wherever a report must look the same: a visit report on screen,
 * printing and the PDF export (`ReportOutput`), and every designer's live
 * preview, which passes the template being edited as `chrome` and the letterhead
 * being edited as `letterhead` over sample data.
 *
 * The header and footer are the LETTERHEAD's — the lab's, shared by every
 * template — and the template decides whether they print. The page is a table
 * so a printout repeats them on every sheet (`thead`/`tfoot`), and each part
 * carries `data-report-part` so the PDF export can capture header, body and
 * footer apart and place them per page.
 *
 * It prints in the report's `language` — the lab's choice — right to left in
 * Arabic; `language` overrides it for a preview of a choice not saved yet.
 */
@Component({
  selector: 'lab-report-sheet',
  templateUrl: './report-sheet.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [DatePipe, NgComponentOutlet, NgTemplateOutlet, LetterheadBlockView, ReportPatientBlock, ReportTrendChart, ReportHistogramView],
})
export class ReportSheet {
  readonly report = input.required<VisitReport>();
  /**
   * The template look of the page — header and footer switches, font, paper,
   * and every table when set. Unset, the page takes the first test's template
   * and each test's table its own.
   */
  readonly chrome = input<Partial<ReportTemplateConfig> | null>(null);
  /** The header and footer to draw; unset, the report's own, or the default. */
  readonly letterhead = input<Letterhead | null>(null);
  /** The language to print in; unset, the report's own, or English. */
  readonly language = input<ReportLanguage | null>(null);
  readonly mode = input<ReportSheetMode>('screen');
  /** On screen, draw the sheet at its paper size with the margins inside. Never for print or PDF, which have real paper. */
  readonly paper = input(false);
  /**
   * Laid out to be cut into pages by `ReportPages`, as the PDF export cuts it:
   * nothing stretched to a page, the signatures inside the body, no footer
   * pinned for print. `mode` still decides what is drawn — in `print`, the
   * header and footer the lab's paper already carries are left out.
   */
  readonly paged = input(false);

  protected readonly isCritical = isCritical;
  /** A framed value's box: wide enough for a short answer, as tall as an empty one's line. */
  protected readonly VALUE_BOX = 'inline-block min-h-[1.5em] min-w-[4.5rem] px-2 text-center';

  protected readonly lang = computed<ReportLanguage>(
    () => this.language() ?? this.report().language ?? 'en',
  );
  protected readonly dir = computed(() => (this.lang() === 'ar' ? 'rtl' : 'ltr'));
  protected readonly labels = computed(() => LABELS[this.lang()]);
  protected readonly font = computed(() => FONTS[this.lang()]);
  protected readonly dates = computed(() => DATE_FORMATS[this.lang()]);


  protected readonly look = computed(() =>
    completeTemplate(this.chrome() ?? this.report().tests[0]?.template),
  );
  protected readonly head = computed(() =>
    completeLetterhead(this.letterhead() ?? this.report().letterhead),
  );
  protected readonly lab = computed<ReportLab | null>(() => this.report().lab ?? null);
  protected readonly paperSize = computed(() => paperSizeMm(this.look().page));
  protected readonly margins = computed(() => pageMarginCss(this.look().page));

  private readonly printing = computed(() => this.mode() === 'print');

  protected readonly headerShown = computed(
    () => this.look().header.show && !(this.printing() && this.look().print.hideHeader),
  );
  /** Printing on paper that carries the letterhead: nothing drawn, the space kept. */
  protected readonly headerReserved = computed(
    () =>
      this.printing() &&
      this.look().header.show &&
      this.look().print.hideHeader &&
      this.look().print.reserveHeaderSpace,
  );
  protected readonly footerShown = computed(
    () => this.look().footer.show && !(this.printing() && this.look().print.hideFooter),
  );
  protected readonly footerReserved = computed(
    () =>
      this.printing() &&
      this.look().footer.show &&
      this.look().print.hideFooter &&
      this.look().print.reserveFooterSpace,
  );
  /** A browser repeats `thead`/`tfoot` on each printed sheet; as a row group they print once. */
  protected readonly repeatDisplay = computed(() =>
    this.look().print.repeatHeader ? null : 'table-row-group',
  );

  /**
   * Whether the sheet is stretched to a whole page — so the FOOTER sits at the
   * foot of it rather than wherever the results happen to end.
   *
   * A `tfoot` prints at the bottom of the table's fragment on each sheet, which
   * on a full page IS the bottom of the page and on a half-empty one is the
   * middle of it. Measured in Chrome: a short report put its footer 47mm under
   * the header; stretched to the page, 256mm — the foot. That fixes the FIRST
   * page only; the last page of a longer report is `pinFooter`'s.
   *
   * On paper (the preview and the printed sheet), never in the PDF export: that
   * draws the footer itself, on every page, at the page's foot already.
   */
  protected readonly filled = computed(() => !this.paged() && (this.paper() || this.mode() === 'print'));

  /**
   * Whether the printed footer is PINNED to the foot of every sheet.
   *
   * The stretch above puts it there on a one-page report only: a long one is
   * taller than the page it is stretched to, so on its LAST page the repeated
   * `tfoot` printed straight under the results, halfway down the paper. Pinned,
   * a copy is drawn `position: fixed` at the bottom under `print`, and the
   * `tfoot` copy turns invisible and only keeps its room.
   *
   * Printing only, and only where the footer repeats: a footer printed once
   * belongs after the results, and a fixed one would print on every page. The
   * PDF export draws its footer at the foot of each page itself.
   *
   * Checked in Chromium (what Chrome, Edge and the desktop app print with) on a
   * two-page report: the footer on the bottom line of both pages, the results
   * stopping above it on the first. An earlier note here said `position: fixed`
   * printed at the TOP of each page; with `bottom: 0` and under `@media print`
   * only, it does not.
   */
  protected readonly pinFooter = computed(
    () => !this.paged() && this.printing() && this.look().print.repeatHeader,
  );
  /**
   * How tall that page is. On the preview it is the paper, which carries the
   * margins as its own padding; printing, the browser takes the margins out of
   * the sheet through `@page`, so this is what is left.
   */
  protected readonly filledHeight = computed<number | null>(() => {
    if (this.paper()) return this.paperSize().height;
    if (!this.filled()) return null;
    const page = this.look().page;
    return this.paperSize().height - page.marginTop - page.marginBottom;
  });

  protected readonly signatures = computed(() =>
    this.look().body.showSignatures ? (this.lab()?.signatures ?? []) : [],
  );
  protected readonly stamp = computed(() =>
    this.look().body.showStamp ? (this.lab()?.stamp ?? '') : '',
  );

  /**
   * The lab as the letterhead draws it: its signatures and stamp only where
   * this template prints them. The template's two switches decide WHETHER a
   * report is signed; a letterhead's `signatures` / `stamp` elements decide
   * WHERE — so a template that turns them off is not signed by its footer
   * either.
   */
  protected readonly letterheadLab = computed<ReportLab | null>(() => {
    const lab = this.lab();
    return lab ? { ...lab, signatures: this.signatures(), stamp: this.stamp() || null } : null;
  });

  /**
   * Which of the signatures and the stamp the letterhead DRAWN on this sheet
   * prints itself. A header or footer that is not drawn — hidden for paper
   * that already carries the letterhead — signs nothing, so the block after the
   * last analysis is still printed then.
   */
  private readonly signedByLetterhead = computed(() => {
    const head = this.head();
    const found = new Set<string>();
    if (this.headerShown()) signingElementsOf(head.header).forEach((type) => found.add(type));
    if (this.footerShown()) signingElementsOf(head.footer).forEach((type) => found.add(type));
    return found;
  });

  /**
   * What the block after the last analysis prints: what the letterhead does not.
   * A letterhead that signs every page from its footer would otherwise sign the
   * last one twice, and on a full last page push that second signature onto a
   * page of its own.
   */
  protected readonly endSignatures = computed(() =>
    this.signedByLetterhead().has('signatures') ? [] : this.signatures(),
  );
  protected readonly endStamp = computed(() => (this.signedByLetterhead().has('stamp') ? '' : this.stamp()));

  /** A test's table settings: the chrome's when given, else the test's own template. */
  protected bodyOf(test: ReportTest): ReportBodyConfig {
    if (this.chrome()) return this.look().body;
    return test.template ? completeTemplate(test.template).body : this.look().body;
  }

  /**
   * Whether the test at `index` starts a page: it takes a page of its own, or
   * the one before it did. Never the first test — the patient block must not
   * stand alone on a page — and the signatures stay with the last.
   */
  protected startsPage(index: number): boolean {
    if (index === 0) return false;
    const tests = this.report().tests;
    return this.ownPage(tests[index]) || this.ownPage(tests[index - 1]);
  }

  /**
   * A page of its own: the ANALYSIS says so (`fullPage` on the test — a blood
   * count, a urine analysis, a lipid profile). Never the report design: its
   * switch was moved onto the tests it printed (2026-12-02).
   */
  private ownPage(test: ReportTest): boolean {
    return test.fullPage === true;
  }

  /**
   * The tests as tables. The API sends a category's tests together, so a run of
   * one category is one table with one column header — two virology tests are
   * two row groups under one head, not two tables.
   */
  protected readonly groups = computed<ReportGroup[]>(() => {
    const groups: ReportGroup[] = [];
    this.report().tests.forEach((test, index) => {
      const body = this.bodyOf(test);
      const category = test.category || null;
      const newPage = this.startsPage(index);
      const last = groups.at(-1);

      // A heading that names ONE analysis cannot stand over two, so a template
      // headed by the test never merges tables.
      const perTest = body.tableHeading === 'test';

      if (last && !newPage && !perTest && last.category === category && sameTable(last.body, body)) {
        last.tests.push(test);
        return;
      }
      groups.push({
        category,
        // Headed by the name, a table always carries its heading: the name is
        // the one thing that changes from table to table.
        heading: perTest ? Boolean(test.name) : Boolean(category) && (category !== last?.category || newPage),
        newPage,
        body,
        tests: [test],
      });
    });
    return groups;
  });

  /**
   * The same alignment as CSS text-align names it — for a heading cell, which
   * is not a flex row. `end` rather than `right`, so an Arabic report aligns
   * the way its own page runs.
   */
  protected textAlignOf(align: ReportAlign): string | null {
    if (align === 'center') return 'center';
    if (align === 'end') return 'end';
    return null;
  }

  /**
   * The heading over a table: the category, or the one analysis it holds.
   *
   * Empty when a template headed by the test meets an analysis with no name —
   * nothing to print, and a blank heading rule over a table looks like a fault.
   */
  protected headingOf(group: ReportGroup): string {
    if (group.body.tableHeading === 'test') return group.tests[0]?.name ?? '';
    return group.category ?? '';
  }

  /**
   * Whether the analysis prints its name on a row of its own.
   *
   * Not when the TABLE is already headed by it: the same page would carry its
   * own title twice, two lines apart.
   */
  /**
   * A culture's block, ready to draw in the template's layout
   * (`body.cultureLayout`): what grew, each organism as a panel — its drugs in
   * Sensitive / Intermediate / Resistant columns, or as lines — and the
   * antibiogram rows for the table. In the REPORT's language (`CULTURE_WORDS`).
   *
   * Null on an analysis that is not a culture, and on a WRITTEN report that
   * places `{{culture}}` itself: the same antibiogram twice on one report is
   * worse than either.
   */
  protected cultureOf(test: ReportTest, body: ReportBodyConfig) {
    const culture = test.culture;
    if (!culture?.growth) return null;
    if (body.layout === 'custom' && /\{\{\s*culture\s*\}\}/i.test(body.customContent ?? '')) return null;

    const words = CULTURE_WORDS[this.lang()];
    const mic = body.cultureMic !== false;
    const panels = cultureIsolates(culture).map((isolate) => {
      const panel = culturePanel(isolate, mic);
      return { ...panel, grid: `repeat(${Math.max(panel.columns.length, 1)}, minmax(0, 1fr))` };
    });
    const rows = antibiogram(culture);
    // The table: the drug's name takes the room, each organism a column wide
    // enough for its answer — and for an MIC beside it, where one is shown.
    const answer = mic && hasMic(rows) ? 'minmax(10rem, max-content)' : 'minmax(7rem, max-content)';
    return {
      words,
      growth: culture.growth,
      layout: body.cultureLayout ?? 'panels',
      mic,
      isolated: panels.length > 1 ? words.isolated.replace('{{n}}', String(panels.length)) : '',
      panels,
      rows,
      tableColumns: `minmax(0, 1fr) repeat(${Math.max(panels.length, 1)}, ${answer})`,
      mark: SUSCEPTIBILITY_MARK,
      ink: SUSCEPTIBILITY_INK,
      wash: SUSCEPTIBILITY_WASH,
    };
  }

  /** A culture's PRELIMINARY report, worded in the report's language — or null. */
  protected preliminaryOf(test: ReportTest) {
    if (!test.preliminary) return null;
    const words = PRELIMINARY_WORDS[this.lang()];
    return { label: words.label, follow: words.follow, text: preliminaryText(test.preliminary, this.lang()) };
  }

  protected showsNameRow(test: ReportTest, body: ReportBodyConfig): boolean {
    return !this.oneRow(test, body) && body.tableHeading !== 'test';
  }

  /**
   * The bespoke renderers registered by the app, if any.
   *
   * Optional on purpose: the sheet is drawn in four places — a visit report, a
   * print job, a PDF capture and every designer's preview — and only an app
   * that registered one has the token at all.
   */
  private readonly renderers = inject(REPORT_TEST_RENDERERS, { optional: true });

  /** The component that draws this analysis instead of the ordinary rows, or null. */
  protected rendererOf(test: ReportTest): Type<unknown> | null {
    return rendererFor(this.renderers, test);
  }

  /** What that component is handed. */
  protected rendererInputs(test: ReportTest, body: ReportBodyConfig): ReportTestRendererInputs {
    return { test, body, lang: this.lang(), mode: this.mode() };
  }

  /**
   * A heading's italics and its underline, as one style object — the
   * analysis's name, the category over its table, the headings inside a test.
   *
   * Written only where it was asked for: a heading the template says nothing
   * about prints exactly as it printed before any of this existed.
   */
  protected headingStyle(italic: boolean, underline: boolean): Record<string, string> {
    const style: Record<string, string> = {};
    if (italic) style['font-style'] = 'italic';
    if (underline) style['text-decoration'] = 'underline';
    return style;
  }

  /**
   * The analysis's written report with its readings filled in.
   *
   * The reference interval and the flag are composed by the SAME helpers the
   * table columns use, so `{{MCV.range}}` and the range column cannot disagree.
   * Cleaned by `cleanReportHtml` — the content is typed by a laboratory, and a
   * template is not a licence to put a script on a patient's report — and NOT
   * by Angular's sanitizer, which drops every `style` attribute: a pasted form
   * printed as bare text, and the picture height `{{image}}` writes was lost.
   *
   * Kept per filled text: a trusted value is a new object each time, and a new
   * object rebuilds the cell on every change detection.
   */
  protected writtenContent(test: ReportTest, body: ReportBodyConfig): SafeHtml {
    const html = this.filledContent(test, body);
    let safe = this.written.get(html);
    if (!safe) {
      if (this.written.size > 100) this.written.clear();
      safe = this.domSanitizer.bypassSecurityTrustHtml(cleanReportHtml(html));
      this.written.set(html, safe);
    }
    return safe;
  }

  private readonly domSanitizer = inject(DomSanitizer);
  private readonly written = new Map<string, SafeHtml>();

  private filledContent(test: ReportTest, body: ReportBodyConfig): string {
    return fillReportContent(body.customContent, {
      test,
      imageMaxHeight: body.imageMaxHeight,
      report: this.report(),
      age: ageOnVisit(this.report().patient.dateOfBirth, this.report().visit.createdAt, this.lang()),
      sex: sexWord(this.lang(), this.report().patient.gender),
      date: this.report().visit.createdAt
        ? new Date(this.report().visit.createdAt).toLocaleDateString(
            this.lang() === 'ar' ? 'ar-EG' : 'en-GB',
          )
        : '',
      rangeOf: (parameter) => this.rangeInline(parameter),
      flagOf: (flag) => (flag ? this.flagText(flag) : ''),
      culture: { layout: body.cultureLayout, mic: body.cultureMic, language: this.lang() },
    });
  }

  /**
   * How the readings sit when they are not a table.
   *
   * `twoColumns` for an analysis of many short answers — a urine strip reads
   * down two columns in a third of the paper a table takes. `prose` for one
   * that reads as sentences: a microbiology or histopathology report, where a
   * table leaves three empty columns down the right of every line.
   */
  protected layoutClass(layout: ReportBodyLayout): string {
    return layout === 'twoColumns'
      ? 'grid grid-cols-2 gap-x-8 gap-y-1'
      : 'flex flex-col gap-1';
  }

  /** Columns in a table: test, result, and the three the template may hide — unit, range, flag. */
  protected columnsOf(body: ReportBodyConfig): number {
    return 2 + (body.showUnit ? 1 : 0) + (body.showReferenceRange ? 1 : 0) + (body.showFlag ? 1 : 0);
  }

  /**
   * Whether this table carries a pictures column: any analysis in it has one.
   *
   * Per TABLE and not per analysis, because columns are the table's — a picture
   * on the second of three tests still opens the column, and the other two
   * simply leave it empty.
   */
  /**
   * Whether the table has its last column: pictures, or a trend chart. Both are
   * the analysis's own, beside its readings, and share the one column — so a
   * chart takes exactly the path a picture does (its cell, its rowspan).
   */
  protected hasImages(group: ReportGroup): boolean {
    return group.tests.some((test) => this.sideOf(test) !== null);
  }

  /** Whether any analysis in the table brings pictures — the column is headed by them then. */
  protected hasPictures(group: ReportGroup): boolean {
    return group.tests.some((test) => Boolean(test.images?.length) && !this.placesOwnImages(test));
  }

  /** Whether an analysis in the table brings histograms — the column is headed by them when it brings no pictures. */
  protected hasHistograms(group: ReportGroup): boolean {
    return group.tests.some((test) => Boolean(test.histograms?.length) && !this.placesOwnHistograms(test));
  }

  /**
   * What an analysis puts in the last column: the analyser's histograms first
   * (a blood count's WBC, RBC, PLT), then a trend chart per reading with a
   * history, then its pictures. Null when it has none, so the cell is empty.
   */
  protected sideOf(test: ReportTest): { histograms: ReportHistogram[]; images: ReportImage[]; trends: ReportTrend[] } | null {
    const histograms = test.histograms?.length && !this.placesOwnHistograms(test) ? test.histograms : [];
    const images = test.images?.length && !this.placesOwnImages(test) ? test.images : [];
    const trends = this.rendererOf(test) ? [] : reportTrends(test);
    return histograms.length || images.length || trends.length ? { histograms, images, trends } : null;
  }

  /** The earlier visits that print a line: those with at least one reading meant for it. */
  protected printedPrevious(test: ReportTest): ReportPreviousResult[] {
    return (test.previous ?? []).filter((earlier) => this.printedReadings(earlier).length > 0);
  }

  /** The readings an earlier visit PRINTS in its line — not those sent only for a chart. */
  protected printedReadings(earlier: ReportPreviousResult): ReportPreviousResult['readings'] {
    return earlier.readings.filter((reading) => reading.print !== false);
  }

  /**
   * Whether a WRITTEN report puts its own pictures on the page.
   *
   * Then the column is not opened for it: a photograph printed once where the
   * laboratory placed it and again in a column beside it is worse than either
   * on its own. A written report that names no image keeps the column.
   */
  protected placesOwnImages(test: ReportTest): boolean {
    const body = this.bodyOf(test);
    return body.layout === 'custom' && /\{\{\s*images?\b/i.test(body.customContent ?? '');
  }

  /**
   * Whether a WRITTEN report puts the analyser's histograms on the page itself
   * (`{{histogram.wbc}}`, `{{histograms}}`) — then none goes to the column, by
   * the rule its pictures follow.
   */
  protected placesOwnHistograms(test: ReportTest): boolean {
    const body = this.bodyOf(test);
    return body.layout === 'custom' && /\{\{\s*histograms?\b/i.test(body.customContent ?? '');
  }

  /**
   * The pictures cell's `rowspan`. Larger than any analysis prints: a cell can
   * never span past its own row group, and each analysis is one, so this lands
   * on the last row of the test whatever rows it has.
   */
  protected readonly PICTURE_ROWSPAN = 999;

  /**
   * Whether a test prints as ONE row: it measures a single value and its
   * template says so (`singleValueOneRow`, on by default). "HBs Antigen" over
   * "HBs Ag | Negative" says one thing twice whether or not the two names match,
   * so this goes by the count, never by comparing names.
   */
  protected oneRow(test: ReportTest, body: ReportBodyConfig): boolean {
    return body.singleValueOneRow && test.parameters.length === 1 && !test.culture;
  }

  /**
   * What a value's row is labelled: the report key the lab set for printing;
   * otherwise, on a one-row test, the TEST's name — what the doctor ordered —
   * and the value's own name everywhere else.
   */
  protected labelOf(test: ReportTest, parameter: ReportParameter, body: ReportBodyConfig): string {
    if (parameter.reportKey) return parameter.reportKey;
    return this.oneRow(test, body) ? test.name : parameter.name;
  }

  /** The note saved with the result, as far as the template prints it; '' when it does not. */
  protected commentOf(test: ReportTest, body: ReportBodyConfig): string {
    return body.showComment ? (test.comment?.trim() ?? '') : '';
  }

  /** Whether earlier results or a comment print under the rows — then the last row draws no line. */
  protected hasTrailer(test: ReportTest, body: ReportBodyConfig): boolean {
    return this.printedPrevious(test).length > 0 || !!this.commentOf(test, body);
  }

  /** Who performed and verified it, as far as the template prints them; null when neither prints. */
  protected signedBy(
    test: ReportTest,
    body: ReportBodyConfig,
  ): { performedBy: string; verifiedBy: string } | null {
    const performedBy = body.showPerformedBy ? (test.performedBy ?? '') : '';
    const verifiedBy = body.showVerifiedBy ? (test.verifiedBy ?? '') : '';
    return performedBy || verifiedBy ? { performedBy, verifiedBy } : null;
  }

  /**
   * The reference column, one entry per printed line — a banded interval
   * ("Normal 70 – 109" / "Prediabetic 110 – 126" / "Diabetic > 126") reads
   * down the cell rather than running together. See `referenceLines`.
   */
  protected rangeLines(parameter: Pick<ReportParameter, 'displayText' | 'normalFrom' | 'normalTo' | 'textOptions'>): string[] {
    return referenceLines(this.rangeOf(parameter));
  }

  /** The interval on one line, for the brackets of a sentence and for `{{CODE.range}}`. */
  protected rangeInline(parameter: Pick<ReportParameter, 'displayText' | 'normalFrom' | 'normalTo' | 'textOptions'>): string {
    return referenceInline(this.rangeOf(parameter));
  }

  /** What prints in the reference column: prose, a numeric band, or the normal answers. */
  /** Takes either half of a pair: both carry the same interval fields. */
  protected rangeOf(parameter: Pick<ReportParameter, 'displayText' | 'normalFrom' | 'normalTo' | 'textOptions'>): string {
    if (parameter.displayText) return parameter.displayText;
    const hasBand =
      parameter.normalFrom !== null &&
      parameter.normalFrom !== undefined &&
      parameter.normalTo !== null &&
      parameter.normalTo !== undefined;
    if (hasBand) return `${parameter.normalFrom} – ${parameter.normalTo}`;
    return parameter.textOptions?.join(', ') ?? '';
  }

  /** The line under a value row, when the test's template draws one. */
  protected rowBorderOf(body: ReportBodyConfig): string | null {
    return body.rowBorder ? `1px ${body.rowBorderStyle} ${body.rowBorderColor}` : null;
  }

  /**
   * The frame round a VALUE (`valueBorder`) — the boxes of a printed form, so
   * the eye finds the answer rather than the label. Null draws none.
   */
  protected valueBorderOf(body: ReportBodyConfig): string | null {
    return body.valueBorder ? `1px ${body.valueBorderStyle} ${body.valueBorderColor}` : null;
  }

  /**
   * An alignment as flexbox names it. The setting speaks in reading order —
   * start and end, not left and right — so an Arabic report centres and
   * aligns the way the page runs rather than the way English does.
   */
  protected alignOf(align: ReportAlign): string | null {
    //  writes nothing: it is the flex default, and a template that was
    // never touched must leave the markup exactly as it was.
    if (align === 'center') return 'center';
    if (align === 'end') return 'flex-end';
    return null;
  }

  /** The line under a sub-category heading; none at width 0. */
  protected subCategoryBorderOf(body: ReportBodyConfig): string | null {
    return body.subCategoryBorderWidth > 0
      ? `${body.subCategoryBorderWidth}px ${body.subCategoryBorderStyle} ${body.subCategoryBorderColor}`
      : null;
  }

  /** The line under a section heading; none at width 0. */
  protected sectionBorderOf(body: ReportBodyConfig): string | null {
    return body.sectionBorderWidth > 0
      ? `${body.sectionBorderWidth}px ${body.sectionBorderStyle} ${body.sectionBorderColor}`
      : null;
  }

  /** Criticals take the template's critical tint; the rest alternate. */
  protected rowBackground(body: ReportBodyConfig, parameter: ReportParameter, index: number): string {
    if (isCritical(parameter.flag)) return body.criticalColor;
    return index % 2 === 1 ? body.altRowColor : 'transparent';
  }

  protected flagText(flag: string): string {
    return FLAG_LETTERS[flag] ?? FLAG_WORDS[this.lang()][flag] ?? flag;
  }

  protected flagColour(flag: string): string {
    return FLAG_COLOUR[flag] ?? 'inherit';
  }

  protected sampleType(type: string | null | undefined): string {
    return type ? (SAMPLE_TYPE[this.lang()][type] ?? type) : '';
  }

}
