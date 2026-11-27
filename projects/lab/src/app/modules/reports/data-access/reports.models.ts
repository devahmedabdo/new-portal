import type {
  Letterhead,
  PartialTemplate,
  ReportBodyConfig,
  ReportPageConfig,
  ReportPrintConfig,
} from '@lab-shared/reports';

import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';

/**
 * The dashboard's records around a report's look: templates (API guide section
 * 5.8), the lab's letterhead, and the platform's design library.
 *
 * The look itself — letterhead, body, page, print — and the report data it is
 * drawn over live in `@lab-shared/reports`, shared with the portal.
 */

/** A test a template prints, as the list and detail reads populate it. */
export interface ReportTemplateTest {
  _id: ObjectId;
  name: string;
  code: string;
}

export interface ReportTemplateRow extends SoftDeletable {
  name: LocalizedText;
  isDefault: boolean;
  /** Whether it prints the lab letterhead's header and footer. */
  header: { show: boolean };
  footer: { show: boolean };
  body: ReportBodyConfig;
  page: ReportPageConfig;
  print: ReportPrintConfig;
  /** The platform design this was imported from, when it was. */
  templateRef?: ObjectId | null;
  /**
   * The tests this template prints; the default covers the rest. Populated on
   * `GET /report-templates` and `GET /:id`, bare ids from the link endpoints.
   * A test is bound to one template at most — linking moves it.
   */
  tests?: (ObjectId | ReportTemplateTest)[];
}

/** Every block has server defaults, so a minimal create can send `name` alone. */
export interface ReportTemplatePayload {
  name: LocalizedText;
  isDefault?: boolean;
  header?: { show?: boolean };
  footer?: { show?: boolean };
  body?: Partial<ReportBodyConfig>;
  page?: Partial<ReportPageConfig>;
  print?: Partial<ReportPrintConfig>;
}

/**
 * `GET /report-templates/letterhead` — the lab's letterhead. `saved: false`
 * while it is still derived from the default template's old header and footer.
 */
export interface LabLetterhead extends Letterhead {
  /** What the lab's reports print their own words in; English until chosen. */
  language?: import('@lab-shared/reports').ReportLanguage;
  saved: boolean;
}

/** A design the platform prepared, as the library lists it. */
export interface ReportDesignLibraryItem extends PartialTemplate {
  _id: ObjectId;
  name: LocalizedText;
  code: string;
  description?: string | null;
  /**
   * The letterhead importing would actually apply — the design's own, or the
   * platform letterhead it points at. Resolved server-side, so the preview and
   * the import can never disagree.
   */
  letterhead: Letterhead;
  /** The platform letterhead it points at, or null for a design carrying its own. */
  letterheadId?: ObjectId | null;
  letterheadName?: LocalizedText | null;
  /** Templates this lab has already made from it. */
  importedCount: number;
}

/**
 * A platform LETTERHEAD offered on its own
 * (`GET /report-templates/letterhead-library`).
 *
 * A different decision from importing a design: this replaces the header and
 * footer every template prints and touches nothing else, where importing a
 * design makes a new template and can change how the results are laid out.
 */
export interface LetterheadLibraryItem {
  _id: ObjectId;
  name: LocalizedText;
  code: string;
  description?: string | null;
  letterhead: Letterhead;
}

/** `POST /report-templates/library/:designId/import`. */
export interface ImportDesignPayload {
  isDefault?: boolean;
  /** Also replace the lab's letterhead — shared by every template — with the design's. */
  applyLetterhead?: boolean;
}

/** The populated tests of a template; bare ids are skipped. */
export function templateTests(row: ReportTemplateRow | null | undefined): ReportTemplateTest[] {
  return (row?.tests ?? []).filter(
    (test): test is ReportTemplateTest => typeof test === 'object' && test !== null,
  );
}

/** Every test id a template prints, populated or not. */
export function templateTestIds(row: ReportTemplateRow | null | undefined): ObjectId[] {
  return (row?.tests ?? []).map((test) => (typeof test === 'string' ? test : test._id));
}
