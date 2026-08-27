import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  AcknowledgePayload,
  CriticalAlertRow,
  MarkFailedPayload,
  ResultPayload,
  ResultRow,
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
   * Enter or amend the results for one test. `value` is a string for every
   * parameter type; the backend parses it, picks the reference range for the
   * patient's gender and age, and flags each value — raising a critical alert
   * when a value falls outside the critical bounds.
   */
  enter(visitItemId: ObjectId, payload: ResultPayload): Observable<ResultRow> {
    return this.api.post<ResultRow>(`${this.path}/visit-items/${visitItemId}`, payload);
  }

  /**
   * Supervisor sign-off. Rejected with 400 when the result is still `pending`
   * (nothing entered) or already verified. Verification flips the visit item
   * to `verified` and may complete the visit.
   */
  verify(resultId: ObjectId, payload: VerifyPayload = {}): Observable<ResultRow> {
    return this.api.patch<ResultRow>(`${this.path}/${resultId}/verify`, payload);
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
