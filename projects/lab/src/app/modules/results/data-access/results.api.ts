import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  AcknowledgePayload,
  CriticalAlertRow,
  MarkFailedPayload,
  PreviousResult,
  ResultPayload,
  ResultRow,
  ResultSheet,
  SampleContextChange,
  SampleContextPayload,
  VerifyPayload,
} from './results.models';

/**
 * Results (API guide section 5.6). Entry is addressed by VISIT ITEM id, while
 * verification is addressed by RESULT id — the two are different records.
 */
@Injectable({ providedIn: 'root' })
export class ResultsApi extends LisResource<ResultRow, ResultPayload> {
  static readonly PATH = 'results';
  readonly path = ResultsApi.PATH;

  /**
   * Correct a visit's sample context after results exist, re-judging them.
   *
   * `PATCH /visits/:id` REFUSES a context change once anything is resulted,
   * because the flags on those results were computed from the old context. This
   * endpoint is the way through: the context is written and every result on the
   * visit is judged again against it — the interval resolved anew, the flag
   * recomputed, a newly critical reading raising its alert. Refused when a
   * result is already verified (`visitContextVerified`): that is an amendment,
   * not a correction.
   *
   * It answers with the visit and HOW MANY results were re-judged, so the screen
   * can say what it did rather than implying nothing happened.
   */
  changeSampleContext(
    visitId: ObjectId,
    payload: SampleContextPayload,
  ): Observable<SampleContextChange> {
    return this.api.patch<SampleContextChange>(
      `${this.path}/visits/${visitId}/sample-context`,
      payload,
    );
  }

  /**
   * Enter or amend the results for one test. `value` is a string for every
   * parameter type; the backend parses it, picks the reference range for the
   * patient's gender and age, and flags each value — raising a critical alert
   * when a value falls outside the critical bounds.
   */
  enter(visitItemId: ObjectId, payload: ResultPayload): Observable<ResultRow> {
    return this.api.post<ResultRow>(`${this.path}/visit-items/${visitItemId}`, payload);
  }

  /**
   * The entry form for one item: every column composed with its reusable
   * definition, and the interval that applies to THIS patient already resolved
   * server-side — so the form can preview a reading without re-implementing
   * profile matching. A preview only; the save re-resolves.
   */
  /** The patient's earlier results for this item's analysis, newest first. */
  previous(visitItemId: ObjectId, limit = 3): Observable<PreviousResult[]> {
    return this.api.get<PreviousResult[]>(
      `${this.path}/visit-items/${visitItemId}/previous?limit=${limit}`,
    );
  }

  sheet(visitItemId: ObjectId): Observable<ResultSheet> {
    return this.api.get<ResultSheet>(`${this.path}/visit-items/${visitItemId}/sheet`);
  }

  /**
   * Supervisor sign-off. Rejected with 400 when the result is still `pending`
   * (nothing entered) or already verified. Verification flips the visit item
   * to `verified` and may complete the visit.
   */
  verify(resultId: ObjectId, payload: VerifyPayload = {}): Observable<ResultRow> {
    return this.api.patch<ResultRow>(`${this.path}/${resultId}/verify`, payload);
  }

  /**
   * Attaches a picture to a result — urine sediment, an analyser histogram.
   *
   * Multipart, so the body is a `FormData` and NOT a JSON payload. Nothing sets
   * a Content-Type here, which is what lets the browser write the multipart
   * boundary itself; setting one by hand produces a request the server cannot
   * split into parts.
   *
   * The picture is scaled down before it reaches here — see `downscaleImage()`.
   */
  addImage(resultId: ObjectId, file: Blob, name: string, caption?: string): Observable<ResultRow> {
    const body = new FormData();
    body.append('file', file, name);
    if (caption?.trim()) body.append('caption', caption.trim());
    return this.api.post<ResultRow>(`${this.path}/${resultId}/images`, body);
  }

  removeImage(resultId: ObjectId, imageId: ObjectId): Observable<ResultRow> {
    return this.api.delete<ResultRow>(`${this.path}/${resultId}/images/${imageId}`);
  }

  /**
   * One attached picture's bytes, for a thumbnail.
   *
   * Fetched rather than linked: the endpoint is behind the token, and an
   * `<img src>` pointing at it would be issued without one. The REPORT does
   * not come through here — the API embeds each picture in the report itself,
   * because a printed page cannot fetch anything at all.
   */
  imageBytes(resultId: ObjectId, imageId: ObjectId): Observable<Blob> {
    return this.api.blob(`${this.path}/${resultId}/images/${imageId}`);
  }
}

/**
 * Critical alerts (API guide section 5.7) — view and two state transitions,
 * no create: alerts are raised by the backend when a result crosses a critical
 * bound.
 */
@Injectable({ providedIn: 'root' })
export class CriticalAlertsApi extends LisResource<CriticalAlertRow> {
  static readonly PATH = 'critical-alerts';
  readonly path = CriticalAlertsApi.PATH;

  /**
   * Everything still awaiting notification, unpaginated — for the dashboard
   * widget and the bell badge.
   */
  pending(): Observable<CriticalAlertRow[]> {
    return this.api.get<CriticalAlertRow[]>(`${this.path}/pending`);
  }

  /** We reached someone. Acknowledging twice returns 400. */
  acknowledge(id: ObjectId, payload: AcknowledgePayload): Observable<CriticalAlertRow> {
    return this.api.patch<CriticalAlertRow>(`${this.path}/${id}/acknowledge`, payload);
  }

  /** We tried and could not reach anyone. */
  markFailed(id: ObjectId, payload: MarkFailedPayload): Observable<CriticalAlertRow> {
    return this.api.patch<CriticalAlertRow>(`${this.path}/${id}/mark-failed`, payload);
  }
}
