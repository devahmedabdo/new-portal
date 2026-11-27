import type { Letterhead } from '@lab-shared/reports';

import { LocalizedText, SoftDeletable } from '../../../core/models/admin.models';

/**
 * A ready LETTERHEAD the platform offers
 * (`/catalogue-templates/letterheads`) — the header and footer of a printed
 * report, and nothing else.
 *
 * It is its own record rather than a corner of a report design, and the
 * distinction is the one to keep straight here: a design is a whole look (the
 * tables, the paper, the printing), a letterhead is only what sits above and
 * below them. A laboratory that likes a header but not the tables under it
 * imports THIS — `POST /report-templates/letterhead-library/:id/import` — and
 * none of its templates change.
 *
 * A design POINTS at one (`letterheadId`) and may override it. Like everything
 * in the catalogue, an import is a COPY: editing one here never reaches a
 * laboratory that already took it.
 */
export interface TemplateLetterheadRow extends SoftDeletable {
  name: LocalizedText;
  /** Required, upper-cased and unique. */
  code: string;
  description?: string | null;
  /** `false` keeps it out of every lab's library without deleting it. */
  isActive?: boolean;
  letterhead?: Letterhead | null;
}

export interface TemplateLetterheadPayload {
  name: LocalizedText;
  code: string;
  description?: string | null;
  isActive?: boolean;
  /** Replaces the whole letterhead when sent — its rows are a list, not a record. */
  letterhead?: Letterhead;
}
