import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';

/**
 * What the operator must act on about offline licences —
 * `apps/admin/src/modules/licences` (`/licence-alerts`, FRONTEND.md there).
 */
export interface CancelledAlert {
  licenceId: string;
  tenantId: string;
  customer: { code: string; name: { ar: string; en: string } } | null;
  installation: string;
  releasedAt: string;
  /** The customer's live key gave this licence: a Reset frees it for the new PC. */
  canReset: boolean;
}

export interface CopyAlert {
  _id: string;
  tenantId: string;
  customer: { code: string; name: { ar: string; en: string } } | null;
  installation: string;
  /** A server too old to name its PC: a copy, or the laboratory's own server rolled back. */
  olderServer: boolean;
  firstAt: string;
  lastAt: string;
  count: number;
}

export interface LicenceAlerts {
  cancelled: CancelledAlert[];
  copies: CopyAlert[];
}

@Injectable({ providedIn: 'root' })
export class LicenceAlertsApi {
  private readonly api = inject(ApiService);
  static readonly PATH = 'licence-alerts';

  list(): Observable<LicenceAlerts> {
    return this.api.get<LicenceAlerts>(LicenceAlertsApi.PATH);
  }

  summary(): Observable<{ count: number }> {
    return this.api.get<{ count: number }>(`${LicenceAlertsApi.PATH}/summary`);
  }

  seenCancellation(licenceId: string): Observable<{ seen: true }> {
    return this.api.post<{ seen: true }>(`${LicenceAlertsApi.PATH}/cancelled/${licenceId}/seen`, {});
  }

  seenCopy(id: string): Observable<{ seen: true }> {
    return this.api.post<{ seen: true }>(`${LicenceAlertsApi.PATH}/copies/${id}/seen`, {});
  }
}
