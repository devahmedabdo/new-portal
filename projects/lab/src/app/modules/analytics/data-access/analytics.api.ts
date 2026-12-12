import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { AnalyticsQuery, AnalyticsReport, AnalyticsReportKey } from './analytics.models';

/** The reports — one read each, `GET /analytics/<report>`. */
@Injectable({ providedIn: 'root' })
export class AnalyticsApi {
  static readonly PATH = 'analytics';
  private readonly api = inject(ApiService);

  report(key: AnalyticsReportKey, query: AnalyticsQuery): Observable<AnalyticsReport> {
    const params = new URLSearchParams({ from: query.from, to: query.to, tz: query.tz, groupBy: query.groupBy });
    if (query.branchId) params.set('branchId', query.branchId);
    if (query.testId) params.set('testId', query.testId);
    return this.api.get<AnalyticsReport>(`${AnalyticsApi.PATH}/${key}?${params}`);
  }
}
