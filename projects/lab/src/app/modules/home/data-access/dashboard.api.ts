import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { DashboardOverview, DashboardQuery } from './dashboard.models';

/** The one request the landing page makes. */
@Injectable({ providedIn: 'root' })
export class DashboardApi {
  static readonly PATH = 'dashboard';
  private readonly api = inject(ApiService);

  overview(query: DashboardQuery): Observable<DashboardOverview> {
    const params = new URLSearchParams({ from: query.from, to: query.to, tz: query.tz });
    if (query.branchId) params.set('branchId', query.branchId);
    return this.api.get<DashboardOverview>(`${DashboardApi.PATH}?${params}`);
  }
}
