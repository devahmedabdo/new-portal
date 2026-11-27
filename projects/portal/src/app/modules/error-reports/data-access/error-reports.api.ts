import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { ErrorGroupDetail, ErrorGroupRow, ErrorState, ErrorSummary } from './error-reports.models';

/**
 * `apps/admin/src/modules/error-reports` — what failed at the customers,
 * grouped. Read-only but for the operator's decision on each group.
 */
@Injectable({ providedIn: 'root' })
export class ErrorReportsApi extends AdminResource<ErrorGroupRow> {
  static readonly PATH = 'error-reports';
  readonly path = ErrorReportsApi.PATH;

  summary(): Observable<ErrorSummary> {
    return this.api.get<ErrorSummary>(`${this.path}/summary`);
  }

  detail(id: string): Observable<ErrorGroupDetail> {
    return this.api.get<ErrorGroupDetail>(`${this.path}/${id}`);
  }

  setState(id: string, state: ErrorState): Observable<ErrorGroupRow> {
    return this.api.patch<ErrorGroupRow>(`${this.path}/${id}`, { state });
  }
}
