import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { LisResource } from '../../../core/services/lis-resource';
import { DoctorPayload, DoctorPeriod, DoctorReferrals, DoctorRow, DoctorStats } from './doctors.models';

/**
 * The doctors list. A visit's doctor field reads `doctors/lookup` through the
 * cache (`api="doctors"`), not this client.
 */
@Injectable({ providedIn: 'root' })
export class DoctorsApi extends LisResource<DoctorRow, DoctorPayload> {
  static readonly PATH = 'doctors';
  readonly path = DoctorsApi.PATH;

  /** His page: referrals, patients, billed and commission over the period, month by month. */
  stats(id: ObjectId, period: DoctorPeriod): Observable<DoctorStats> {
    const params = new URLSearchParams({ from: period.from, to: period.to, tz: period.tz });
    return this.api.get<DoctorStats>(`${this.path}/${id}/stats?${params}`);
  }

  /** The visits he referred in the period, newest first, with what each earned him. */
  referrals(id: ObjectId, period: DoctorPeriod, page = 1, limit = 10): Observable<DoctorReferrals> {
    const params = new URLSearchParams({ from: period.from, to: period.to, tz: period.tz, page: String(page), limit: String(limit) });
    return this.api.get<DoctorReferrals>(`${this.path}/${id}/referrals?${params}`);
  }
}
