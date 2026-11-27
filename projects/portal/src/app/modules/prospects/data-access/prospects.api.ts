import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { ProspectMatch, ProspectPayload, ProspectRow, ProspectStats, ProspectSummary } from './prospects.models';

/**
 * `/prospects` — the people we reach out to (`apps/admin/src/modules/prospects`).
 * The usual collection, plus the follow-ups due, the analysis, and "saved already?".
 */
@Injectable({ providedIn: 'root' })
export class ProspectsApi extends AdminResource<ProspectRow, ProspectPayload> {
  static readonly PATH = 'prospects';
  readonly path = ProspectsApi.PATH;

  summary(): Observable<ProspectSummary> {
    return this.api.get<ProspectSummary>(`${this.path}/summary`);
  }

  /** The analysis of who was added between two Cairo days (inclusive, both optional). */
  stats(range: { from?: string | null; to?: string | null }): Observable<ProspectStats> {
    const query = new URLSearchParams();
    if (range.from) query.set('from', range.from);
    if (range.to) query.set('to', range.to);
    const qs = query.toString();
    return this.api.get<ProspectStats>(`${this.path}/stats${qs ? `?${qs}` : ''}`);
  }

  /** Is this person saved already — by their link, or their number? `exclude` is the one being edited. */
  check(probe: { profileUrl?: string | null; phone?: string | null; exclude?: string | null }): Observable<{ match: ProspectMatch | null }> {
    const query = new URLSearchParams();
    if (probe.profileUrl) query.set('profileUrl', probe.profileUrl);
    if (probe.phone) query.set('phone', probe.phone);
    if (probe.exclude) query.set('exclude', probe.exclude);
    return this.api.get<{ match: ProspectMatch | null }>(`${this.path}/check?${query.toString()}`);
  }
}
