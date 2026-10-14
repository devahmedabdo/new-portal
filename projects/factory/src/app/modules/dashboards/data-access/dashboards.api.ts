import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import {
  DashboardWindow,
  FactoryOverview,
  ProductionDashboard,
  ProfitabilityDashboard,
  WasteDashboard,
} from './dashboards.models';

/**
 * The factory dashboards — `apps/erp/src/modules/dashboards`.
 *
 * Not an `ErpResource`: there is no collection behind any of these, only
 * aggregations. No list, no lookup, no soft delete.
 *
 * Each endpoint is gated on the module it READS — production and waste on
 * `erp_production_runs:view`, profitability on `erp_sales_invoices:view` — so a
 * screen that shows more than one has to tolerate a 403 on part of it.
 */
@Injectable({ providedIn: 'root' })
export class DashboardsApi {
  private readonly api = inject(ApiService);
  private readonly path = 'dashboards';

  /**
   * Everything the landing page needs, in ONE request.
   *
   * Unlike its siblings this needs **no permission at all** — the endpoint
   * declares none and reports per key, so it never 403s. A caller who may not
   * see users gets `users: { value: null, permitted: false }` and a 200.
   *
   * It replaced eight list calls that fetched a row each only to read the
   * total off the envelope.
   */
  overview(query: DashboardWindow): Observable<FactoryOverview> {
    return this.api.get<FactoryOverview>(
      `${this.path}/overview${this.query(query)}`,
    );
  }

  /** Output, yield and rate, over a window. */
  production(query: DashboardWindow): Observable<ProductionDashboard> {
    return this.api.get<ProductionDashboard>(
      `${this.path}/production${this.query(query)}`,
    );
  }

  /** Waste by kind and by stage, with what disposal cost. */
  waste(query: DashboardWindow): Observable<WasteDashboard> {
    return this.api.get<WasteDashboard>(`${this.path}/waste${this.query(query)}`);
  }

  /** Revenue against the ledger's cost of what was despatched, per customer. */
  customerProfitability(
    query: DashboardWindow,
  ): Observable<ProfitabilityDashboard> {
    return this.api.get<ProfitabilityDashboard>(
      `${this.path}/customer-profitability${this.query(query)}`,
    );
  }

  private query(range: DashboardWindow): string {
    const parts = Object.entries(range)
      .filter(([, value]) => Boolean(value))
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
    return parts.length ? `?${parts.join('&')}` : '';
  }
}
