import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import {
  CatalogueImportPayload,
  CatalogueImportSummary,
  CatalogueStatus,
} from '@lab-shared/catalogue';

import { ApiService } from '../../../core/services/api.service';
import { ReferenceTakeSummary, ReferenceUpdate } from './reference-updates.models';

/**
 * The laboratory pulling the platform catalogue into itself (`/catalogue`).
 *
 * The portal pushes the same catalogue from the other side
 * (`/tenants/:id/catalogue`); the shapes are identical and both screens follow
 * the rules in `@lab-shared/catalogue`. The laboratory is resolved from the
 * signed-in session, never from the payload, so a lab cannot import into
 * another lab by supplying an id.
 */
/** What an offline server holds of the platform library (`GET /catalogue/library`). */
export interface PlatformLibraryStatus {
  version: string | null;
  takenAt: string | null;
  counts: Record<string, number> | null;
}

/** `POST /catalogue/library/refresh` — `failed` carries `reason`: unreachable · not-configured · not-licensed · refused · malformed. */
export interface PlatformLibraryRefresh {
  outcome: 'updated' | 'current' | 'failed';
  reason?: string;
  message?: string;
  relinked?: number;
  unmatched?: number;
  status: PlatformLibraryStatus;
}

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

  /** Imported parameters whose intervals the platform has since changed, both sides in full. */
  referenceUpdates(): Observable<ReferenceUpdate[]> {
    return this.api.get<ReferenceUpdate[]>('catalogue/reference-updates');
  }

  /** An offline server's copy of the platform library — 404 in the cloud, where the library is the platform's own. */
  libraryStatus(): Observable<PlatformLibraryStatus> {
    return this.api.get<PlatformLibraryStatus>('catalogue/library');
  }

  /** Takes the platform library again (an offline server, online). Always 200: the outcome says what happened. */
  refreshLibrary(): Observable<PlatformLibraryRefresh> {
    return this.api.post<PlatformLibraryRefresh>('catalogue/library/refresh', {});
  }

  /** Replaces the named parameters' intervals with the platform's. */
  takeReferences(parameters: string[]): Observable<ReferenceTakeSummary> {
    return this.api.post<ReferenceTakeSummary>('catalogue/reference-updates/take', { parameters });
  }
}
