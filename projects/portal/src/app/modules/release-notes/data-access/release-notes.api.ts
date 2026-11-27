import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/admin.models';
import { AdminResource } from '../../../core/services/admin-resource';
import { PublishedAnswer, ReleaseNoteAudience, ReleaseNotePayload, ReleaseNoteRow } from './release-notes.models';

/**
 * `apps/admin/src/modules/release-notes` — "what's new" for every laboratory.
 *
 * The usual collection, plus the two calls that are this module's own: who a
 * publish would reach, and the publish itself. There is no restore queue and
 * no unpublish on the server: a published note's rows are already in every
 * bell.
 */
@Injectable({ providedIn: 'root' })
export class ReleaseNotesApi extends AdminResource<ReleaseNoteRow, ReleaseNotePayload> {
  static readonly PATH = 'release-notes';
  readonly path = ReleaseNotesApi.PATH;

  audience(): Observable<ReleaseNoteAudience> {
    return this.api.get<ReleaseNoteAudience>(`${this.path}/audience`);
  }

  publish(id: ObjectId): Observable<PublishedAnswer> {
    return this.api.post<PublishedAnswer>(`${this.path}/${id}/publish`, {});
  }
}
