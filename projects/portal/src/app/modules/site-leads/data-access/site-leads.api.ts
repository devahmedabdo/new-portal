import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { LeadState, SiteLeadRow, SiteLeadSummary } from './site-leads.models';

/** `/site-leads` — the landing's demo requests and their follow-up. */
@Injectable({ providedIn: 'root' })
export class SiteLeadsApi extends AdminResource<SiteLeadRow> {
  static readonly PATH = 'site-leads';
  readonly path = SiteLeadsApi.PATH;

  summary(): Observable<SiteLeadSummary> {
    return this.api.get<SiteLeadSummary>(`${this.path}/summary`);
  }

  follow(id: string, body: { leadState?: LeadState; followUp?: string }): Observable<SiteLeadRow> {
    return this.api.patch<SiteLeadRow>(`${this.path}/${id}`, body);
  }
}
