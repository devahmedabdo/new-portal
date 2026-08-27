import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  CollectSamplePayload,
  VisitItem,
  VisitPayload,
  VisitRow,
} from './visits.models';

/**
 * Visits (API guide section 5.5). There is no update or delete: a visit's
 * status is derived from its items, and the only write after creation is
 * recording sample collection.
 */
@Injectable({ providedIn: 'root' })
export class VisitsApi extends LisResource<VisitRow, VisitPayload> {
  static readonly PATH = 'visits';
  readonly path = VisitsApi.PATH;

  /** The per-test rows the lab works on — sample collection and result entry. */
  items(visitId: ObjectId): Observable<VisitItem[]> {
    return this.api.get<VisitItem[]>(`${this.path}/${visitId}/items`);
  }

  /**
   * Record sample collection. Rejected with 400 once the item has left
   * `pending` (`sample already collected`).
   */
  collect(itemId: ObjectId, payload: CollectSamplePayload): Observable<VisitItem> {
    return this.api.patch<VisitItem>(`${this.path}/items/${itemId}/collect`, payload);
  }
}
