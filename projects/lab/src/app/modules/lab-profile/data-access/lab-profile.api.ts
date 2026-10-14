import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { LabProfile, LabProfilePayload } from './lab-profile.models';

/** `/lab-profile` — one document per lab, so there is no id and no list. */
@Injectable({ providedIn: 'root' })
export class LabProfileApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'lab-profile';

  get(): Observable<LabProfile> {
    return this.api.get<LabProfile>(LabProfileApi.PATH);
  }

  update(payload: LabProfilePayload): Observable<LabProfile> {
    return this.api.patch<LabProfile>(LabProfileApi.PATH, payload);
  }
}
