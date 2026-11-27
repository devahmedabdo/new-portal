import type {
  Letterhead,
  ReportBodyConfig,
  ReportPageConfig,
  ReportPrintConfig,
} from '@lab-shared/reports';

import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';

/**
 * A ready report look the platform offers every laboratory
 * (`/catalogue-templates/report-designs`).
 *
 * A laboratory imports one from its dashboard's library and gets a template of
 * its own: the body, page and print settings — and, only if it asks, the
 * letterhead — which is either the design's own or the one it points at in the
 * letterhead library (`letterheadId`). Like everything in the catalogue it is a COPY: editing or deleting
 * a design never reaches a laboratory that already took it.
 *
 * The letterhead and the three blocks are exactly the shapes a laboratory's own
 * letterhead and templates use, which is why both apps draw them with the same
 * `@lab-shared/reports` components.
 */
export interface TemplateReportDesignRow extends SoftDeletable {
  name: LocalizedText;
  /** Required, upper-cased and unique. */
  code: string;
  description?: string | null;
  /** `false` keeps it out of every lab's library without deleting it. */
  isActive?: boolean;
  /**
   * The letterhead from the library this design prints
   * (`/catalogue-templates/letterheads`). Null for a design carrying its own,
   * which is every design drawn before the library existed.
   */
  letterheadId?: ObjectId | null;
  /**
   * The design's OWN `letterhead` wins over the one it points at.
   *
   * Off, the library's prints and the block below is ignored — kept, not
   * blanked, so switching the override back on restores what was drawn.
   */
  overrideLetterhead?: boolean;
  letterhead?: Letterhead | null;
  body?: Partial<ReportBodyConfig>;
  page?: Partial<ReportPageConfig>;
  print?: Partial<ReportPrintConfig>;
}

export interface TemplateReportDesignPayload {
  name: LocalizedText;
  code: string;
  description?: string | null;
  isActive?: boolean;
  /** An id the server does not know is refused: `422 letterheadId: notFound`. */
  letterheadId?: ObjectId | null;
  overrideLetterhead?: boolean;
  /** Replaces the design's whole letterhead when sent. */
  letterhead?: Letterhead;
  /** `parameterOrder` is refused: it names one laboratory's parameters. */
  body?: Partial<Omit<ReportBodyConfig, 'parameterOrder'>>;
  page?: Partial<ReportPageConfig>;
  print?: Partial<ReportPrintConfig>;
}
