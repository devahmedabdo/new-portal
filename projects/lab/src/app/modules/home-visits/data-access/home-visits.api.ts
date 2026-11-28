import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { LisResource } from '../../../core/services/lis-resource';
import { HomeVisitRow, HomeVisitSettings, HomeVisitSettingsPatch, HomeVisitUpdate } from './home-visits.models';

/** The laboratory's side of home visits booked online — a staff token, the app's own transport. */
@Injectable({ providedIn: 'root' })
export class HomeVisitsApi extends LisResource<HomeVisitRow, HomeVisitUpdate> {
  static readonly PATH = 'home-visits';
  readonly path = HomeVisitsApi.PATH;

  private readonly http = inject(HttpClient);

  /** `{ new }` — how many wait for someone to call. */
  waiting(): Observable<{ new: number }> {
    return this.api.get<{ new: number }>(`${this.path}/waiting`);
  }

  settings(): Observable<HomeVisitSettings> {
    return this.api.get<HomeVisitSettings>(`${this.path}/settings`);
  }

  saveSettings(patch: HomeVisitSettingsPatch): Observable<HomeVisitSettings> {
    return this.api.patch<HomeVisitSettings>(`${this.path}/settings`, patch);
  }

  /** The prescription photo, as bytes — through the app's interceptors, which add the staff token. */
  prescription(id: string): Observable<Blob> {
    return this.http.get(`${this.api.baseUrl}/${this.path}/${id}/prescription`, { responseType: 'blob' });
  }
}
