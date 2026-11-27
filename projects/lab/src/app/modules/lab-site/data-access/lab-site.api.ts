import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ApiService } from '../../../core/services/api.service';
import { LabSiteContent, LabSiteView } from './lab-site.models';

/** `/lab-site` — one page per lab, so no id. */
@Injectable({ providedIn: 'root' })
export class LabSiteApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'lab-site';

  get(): Observable<LabSiteView> {
    return this.api.get<LabSiteView>(LabSiteApi.PATH);
  }

  /** The draft; what is live does not change until the next publish. */
  save(content: LabSiteContent): Observable<LabSiteView> {
    return this.api.put<LabSiteView>(LabSiteApi.PATH, content);
  }

  /** The page this content would publish — unsaved content included. */
  preview(content: LabSiteContent): Observable<{ html: string }> {
    return this.api.post<{ html: string }>(`${LabSiteApi.PATH}/preview`, content);
  }

  /** Publishes the SAVED content. */
  publish(): Observable<LabSiteView> {
    return this.api.post<LabSiteView>(`${LabSiteApi.PATH}/publish`, {});
  }

  unpublish(): Observable<LabSiteView> {
    return this.api.post<LabSiteView>(`${LabSiteApi.PATH}/unpublish`, {});
  }
}
