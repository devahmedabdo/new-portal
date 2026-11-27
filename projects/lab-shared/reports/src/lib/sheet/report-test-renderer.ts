import { InjectionToken, Provider, Type } from '@angular/core';

import { ReportBodyConfig, ReportLanguage, ReportTest } from '../report-design.models';

/**
 * A bespoke renderer for ONE analysis.
 *
 * The report draws every analysis the same way — a row per reading under a
 * shared column header — and that is right for the hundreds of analyses that
 * are a list of numbers. It is wrong for the few that are not: a semen analysis
 * that reads as two tables side by side, a histopathology report that is three
 * paragraphs of prose, a blood count a laboratory wants drawn with a histogram.
 *
 * Rather than bending the template settings until they can express all of it —
 * which is how a design system stops being usable for the ordinary case — an
 * analysis can be handed to a component of its own. It prints inside the
 * report: the letterhead still repeats, the patient block still repeats, the
 * page still breaks where the template says, and the signatures still close it.
 * Only the analysis's own block is drawn by somebody else.
 *
 * ## What a renderer gets, and what it owes
 *
 * It receives the analysis, the table settings that apply to it, the report's
 * language and the mode being drawn (`screen` / `print` / `pdf`). It draws into
 * ONE full-width cell, so it may use any layout it likes — a grid, two columns,
 * an SVG chart — without the results table's columns applying to it.
 *
 * Two things it owes the page, both learned the hard way:
 *
 *  - **It cannot be split.** The PDF export slices a page at row boundaries and
 *    reads no CSS, so whatever a renderer draws lands on one page or is cut.
 *    Keep a bespoke block to a page, or give it its own page with `fullPage`.
 *  - **It prints in the REPORT's language**, which is the laboratory's choice
 *    and not the language the app happens to be showing. `lang` is given for
 *    that reason; a renderer that reads the app's locale will print an Arabic
 *    report with English words in the middle of it.
 */
export interface ReportTestRendererInputs extends Record<string, unknown> {
  /** The analysis being drawn, exactly as the sheet has it. */
  test: ReportTest;
  /** The table settings that apply to it — its own template, or the page's. */
  body: ReportBodyConfig;
  /** The report's language: what it must print in. */
  lang: ReportLanguage;
  /** `screen`, `print` or `pdf` — for a renderer that must differ between them. */
  mode: string;
}

/** One entry: the analysis's CODE, and the component that draws it. */
export interface ReportTestRenderer {
  /**
   * The analysis's code, matched case-insensitively — `CBC`, `SEMEN`.
   *
   * The CODE and not the name: a name is bilingual, gets renamed, and is not
   * unique. A report whose bespoke layout silently reverted because somebody
   * tidied a name would be very hard to explain.
   */
  code: string;
  /** Takes the inputs above; anything else it needs it injects. */
  component: Type<unknown>;
}

export const REPORT_TEST_RENDERERS = new InjectionToken<readonly ReportTestRenderer[]>(
  'REPORT_TEST_RENDERERS',
);

/**
 * Registers bespoke renderers for an app.
 *
 * ```ts
 * providers: [
 *   provideReportTestRenderers([{ code: 'SEMEN', component: SemenReport }]),
 * ]
 * ```
 *
 * Multi-provided, so a feature can add its own without knowing what else is
 * registered, and an analysis with no entry prints exactly as it always did.
 */
export function provideReportTestRenderers(renderers: readonly ReportTestRenderer[]): Provider[] {
  return renderers.map((renderer) => ({
    provide: REPORT_TEST_RENDERERS,
    useValue: renderer,
    multi: true,
  }));
}

/** The renderer for this analysis, or null — the ordinary path. */
export function rendererFor(
  renderers: readonly ReportTestRenderer[] | null,
  test: ReportTest,
): Type<unknown> | null {
  const code = test.code?.trim().toUpperCase();
  if (!code || !renderers?.length) return null;
  return renderers.find((entry) => entry.code.trim().toUpperCase() === code)?.component ?? null;
}
