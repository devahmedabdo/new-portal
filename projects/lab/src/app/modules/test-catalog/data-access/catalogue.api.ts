import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CatalogueImportPayload,
  CatalogueImportSummary,
  CatalogueStatus,
} from '@space/core-lab-catalogue';

import { ApiService } from '../../../core/services/api.service';

/**
 * The laboratory pulling the platform catalogue into itself (`/catalogue`).
 *
 * The portal pushes the same catalogue from the other side
 * (`/tenants/:id/catalogue`); the shapes are identical and both screens follow
 * the rules in `@space/core-lab-catalogue`. The laboratory is resolved from the
 * signed-in session, never from the payload, so a lab cannot import into
 * another lab by supplying an id.
 */
@Injectable({ providedIn: 'root' })
export class CatalogueApi {
  private readonly api = inject(ApiService);

  /** The template, annotated with what this laboratory already has. */
  available(): Observable<CatalogueStatus> {
    return this.api.get<CatalogueStatus>('catalogue/available');
  }

  /** Additive: what the lab already has is skipped, never overwritten. */
  import(payload: CatalogueImportPayload): Observable<CatalogueImportSummary> {
    return this.api.post<CatalogueImportSummary>('catalogue/import', payload);
  }
}
