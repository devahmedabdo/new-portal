import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  AddVisitTestsPayload,
  CollectSamplePayload,
  CollectVisitPayload,
  RejectSamplesPayload,
  VisitHistory,
  VisitItem,
  VisitPayload,
  VisitQuote,
  VisitQuotePayload,
  VisitRow,
  VisitUpdatePayload,
} from './visits.models';

/**
 * Visits (API guide section 5.5). There is no delete: a visit's status is
 * derived from its items, and the writes after creation are editing what a
 * visit may still change, adding or removing tests and collecting its samples.
 */
@Injectable({ providedIn: 'root' })
export class VisitsApi extends LisResource<VisitRow, VisitPayload> {
  static readonly PATH = 'visits';
  readonly path = VisitsApi.PATH;

  /**
   * What a visit may still change — never the patient, the tests or anything
   * that priced its invoice. The sample context is refused once results exist.
   */
  override update(id: ObjectId, payload: VisitUpdatePayload): Observable<VisitRow> {
    return this.api.patch<VisitRow>(`${this.path}/${id}`, payload);
  }

  /**
   * What a basket of tests would cost, before the visit exists.
   *
   * The server prices it with the same code that prices the real visit — the
   * price list's rate per test, the test's own price where the list has none,
   * and the insurance company's share off the subtotal. Nothing is written, and
   * an empty basket quotes zero rather than leaving the last figure on screen.
   */
  quote(payload: VisitQuotePayload): Observable<VisitQuote> {
    return this.api.post<VisitQuote>(`${this.path}/quote`, payload);
  }

  /** The per-test rows the lab works on — sample collection and result entry. */
  items(visitId: ObjectId): Observable<VisitItem[]> {
    return this.api.get<VisitItem[]>(`${this.path}/${visitId}/items`);
  }

  /** Everything that happened to the visit, oldest first, each with who did it (`GET /visits/:id/history`). */
  history(visitId: ObjectId): Observable<VisitHistory> {
    return this.api.get<VisitHistory>(`${this.path}/${visitId}/history`);
  }

  /**
   * More tests on an existing visit. The server prices them from the visit's
   * price list and re-prices its invoice; the answer is all the visit's items.
   */
  addTests(visitId: ObjectId, tests: ObjectId[], collectLater: ObjectId[] = []): Observable<VisitItem[]> {
    const body: AddVisitTestsPayload = { tests, ...(collectLater.length ? { collectLater } : {}) };
    return this.api.post<VisitItem[]>(`${this.path}/${visitId}/items`, body);
  }

  /**
   * Takes one test off the visit while it is still pending — no sample, no
   * result, not the last test — and re-prices the invoice server-side. Refused
   * with 400 otherwise, and when the patient has paid more than the visit would
   * then cost; the confirm dialog shows the reason.
   */
  removeTest(visitId: ObjectId, itemId: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${visitId}/items/${itemId}`);
  }

  /**
   * Collects the visit's samples together — each tube with its own sample ID,
   * `<visit code>-<n>`, drawn as `tubes` says.
   * `400 sampleAlreadyCollected` when nothing among them is still pending.
   * Answers with the visit's items.
   */
  collectVisit(visitId: ObjectId, payload: CollectVisitPayload = {}): Observable<VisitItem[]> {
    return this.api.post<VisitItem[]>(`${this.path}/${visitId}/collect`, payload);
  }

  /**
   * Turns samples away — haemolysed, clotted, too little — to be drawn again:
   * each goes back to `pending` and keeps the rejection. Answers with the
   * visit's items. `400 sampleNotRejectable` when one was never drawn or has a result.
   */
  rejectSamples(visitId: ObjectId, payload: RejectSamplesPayload): Observable<VisitItem[]> {
    return this.api.post<VisitItem[]>(`${this.path}/${visitId}/reject-samples`, payload);
  }

  /**
   * One test's sample. Kept for completeness — the app collects a visit's
   * samples together (`collectVisit`).
   */
  collect(itemId: ObjectId, payload: CollectSamplePayload): Observable<VisitItem> {
    return this.api.patch<VisitItem>(`${this.path}/items/${itemId}/collect`, payload);
  }

  /**
   * Cancels the visit and its invoice; nothing is deleted. Refused while the
   * invoice holds payments (`visitHasPayments`) or once a result was entered
   * (`visitHasResults`) — the confirm dialog shows the reason.
   */
  cancel(visitId: ObjectId, reason?: string): Observable<VisitRow> {
    return this.api.patch<VisitRow>(`${this.path}/${visitId}/cancel`, reason ? { reason } : {});
  }
}
