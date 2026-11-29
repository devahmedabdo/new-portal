import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * Every laboratory page at `<code>.spacea.dev`, and the day its free (or paid)
 * year ends — `apps/admin/src/modules/lab-sites` (FRONTEND.md there).
 */
export type LabSiteState = 'due' | 'soon' | 'live' | 'held';

export interface LabSiteRow {
  tenantId: string;
  name: { ar: string; en: string } | null;
  code: string | null;
  hosting: 'cloud' | 'offline';
  customerActive: boolean;
  joinedAt: string | null;
  url: string | null;
  siteState: 'published' | 'unpublished';
  publishedAt: string | null;
  until: string | null;
  /** False: the default — a year after the customer joined. */
  untilSet: boolean;
  daysLeft: number | null;
  state: LabSiteState;
  heldAt: string | null;
  heldBy: string | null;
}

/** `/lab-sites` — the portal's *Lab websites*. */
@Injectable({ providedIn: 'root' })
export class LabSitesApi {
  private readonly api = inject(ApiService);
  static readonly PATH = 'lab-sites';

  list(): Observable<LabSiteRow[]> {
    return this.api.get<LabSiteRow[]>(LabSitesApi.PATH);
  }

  summary(): Observable<{ due: number }> {
    return this.api.get<{ due: number }>(`${LabSitesApi.PATH}/summary`);
  }

  /** The day its period ends (`yyyy-MM-dd`), or null for the free year again. */
  setUntil(tenantId: string, until: string | null): Observable<LabSiteRow> {
    return this.api.patch<LabSiteRow>(`${LabSitesApi.PATH}/${tenantId}`, { until });
  }

  stop(tenantId: string): Observable<LabSiteRow> {
    return this.api.post<LabSiteRow>(`${LabSitesApi.PATH}/${tenantId}/stop`, {});
  }

  resume(tenantId: string): Observable<LabSiteRow & { restored: boolean }> {
    return this.api.post<LabSiteRow & { restored: boolean }>(`${LabSitesApi.PATH}/${tenantId}/resume`, {});
  }
}
