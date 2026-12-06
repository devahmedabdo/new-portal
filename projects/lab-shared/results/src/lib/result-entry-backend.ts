import { InjectionToken } from '@angular/core';
import type { ObjectId } from '@lab-shared/models';
import type { Observable } from 'rxjs';

import type { MicrobiologyLists } from './culture/culture.models';
import type {
  PreviousResult,
  ResultEntryItem,
  ResultPayload,
  ResultSheet,
  SavedResult,
} from './result-entry.models';

/**
 * Where the result entry form gets its sheet and sends what was typed.
 *
 * The form is the same in both apps; what stands behind it is not. The lab app
 * answers from its API, for a real visit item. The portal answers from the
 * platform's catalogue for a sample patient, so an operator can try an
 * analysis's form while improving it — and there nothing is ever stored.
 *
 * What a backend leaves out, the form does not offer: no `enter`, no Save (a
 * trial — said so above the sheet); no `previous`, no button for the earlier
 * results; no `images`, no pictures section; no `printWithPrevious`, no print
 * button.
 */
export interface ResultEntryBackend {
  /** The form for one item: its columns, each with the interval resolved for this patient. */
  sheet(itemId: ObjectId): Observable<ResultSheet>;

  /**
   * Saves the item's result, or amends the one it has. Absent on a TRIAL — the
   * portal's sample patient — where the form previews everything and keeps nothing.
   */
  enter?(itemId: ObjectId, payload: ResultPayload): Observable<SavedResult>;

  /** The patient's earlier results for this item's analysis, newest first. */
  previous?(itemId: ObjectId): Observable<PreviousResult[]>;

  /** The laboratory's organisms, antibiotics and panels, for a culture. */
  microbiologyLists(): Observable<MicrobiologyLists>;

  /** Pictures on a result — a urine sediment, an analyser's histogram. */
  images?: ResultImagesBackend;

  /**
   * Whether amending an APPROVED result asks why. Absent → it asks, as it always
   * did. The lab app answers its visit setting `amendWithoutReason` (the server
   * takes a person's amendment without a reason only while it is on).
   */
  asksAmendmentReason?(): boolean;

  /** "Print with the earlier results": the visit's report, opened once the form closes. */
  printWithPrevious?: {
    /** Whether this user may (a signal read, so the button follows a change). */
    allowed(): boolean;
    open(item: ResultEntryItem): void;
  };
}

export interface ResultImagesBackend {
  /** One picture's bytes, for a thumbnail — fetched, since the endpoint is behind the token. */
  bytes(resultId: ObjectId, imageId: ObjectId): Observable<Blob>;
  /** Attaches a picture (already scaled down — `downscaleImage`). */
  add(resultId: ObjectId, file: Blob, name: string, caption?: string): Observable<SavedResult>;
  remove(resultId: ObjectId, imageId: ObjectId): Observable<SavedResult>;
}

/**
 * The backend the result entry form uses. Each app provides its own — the lab
 * app at its root (`provideLabResultEntry()`), the portal where it opens the
 * form — and there is no default: a form with nothing behind it is a mistake to
 * report, not a form to draw empty.
 */
export const RESULT_ENTRY_BACKEND = new InjectionToken<ResultEntryBackend>('RESULT_ENTRY_BACKEND');
