import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { LisResource } from '../../../core/services/lis-resource';
import { SupplierPayload, SupplierPeriod, SupplierRow, SupplierSummary } from './suppliers.models';

/**
 * The supplier directory. An expense's supplier picker reads `suppliers/lookup`
 * through the cache (`api="suppliers"`), not this client.
 *
 * `deleted()` is the base one: a supplier HAS a `name`, so the deleted rows
 * need no label supplied.
 */
@Injectable({ providedIn: 'root' })
export class SuppliersApi extends LisResource<SupplierRow, SupplierPayload> {
  static readonly PATH = 'suppliers';
  readonly path = SuppliersApi.PATH;

  /**
   * What was spent with one supplier, by category. Both ends are whole days
   * (`yyyy-MM-dd`) and optional: no window is the supplier's whole history.
   */
  summary(id: ObjectId, period: SupplierPeriod = {}): Observable<SupplierSummary> {
    const params = new URLSearchParams();
    if (period.from) params.set('from', period.from);
    if (period.to) params.set('to', period.to);
    const query = params.toString();
    return this.api.get<SupplierSummary>(`${this.path}/${id}/summary${query ? `?${query}` : ''}`);
  }
}
