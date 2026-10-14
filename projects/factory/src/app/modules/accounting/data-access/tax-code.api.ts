import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ErpResource } from '../../../core/services/erp-resource';
import {
  TaxCodeLookup,
  TaxCodePayload,
  TaxCodeRow,
} from './tax-code.models';

/**
 * `apps/erp/src/modules/accounting/tax-codes`.
 *
 * A catalogue, not a tax engine — see that module's `FRONTEND.md`. There is no
 * `post` verb here because a code is not a document: it never reaches the books
 * on its own, and only ever appears there as a figure an invoice snapshotted.
 */
@Injectable({ providedIn: 'root' })
export class TaxCodesApi extends ErpResource<TaxCodeRow, TaxCodePayload> {
  static readonly PATH = 'tax-codes';
  readonly path = TaxCodesApi.PATH;

  /**
   * Active codes only, each carrying its `rate` and `appliesTo`.
   *
   * Overridden for the return type alone: the server puts both in the lookup's
   * `meta_fields` so an invoice form can compute the tax the moment a code is
   * picked. A second request per pick to learn a number this one already
   * carries would be a round trip for nothing.
   *
   * It does **not** filter by side — scope it with `codesForSide()` from the
   * `appliesTo` each row carries.
   */
  override lookup(search?: string): Observable<TaxCodeLookup[]> {
    return this.api.lookup<TaxCodeLookup>(`${this.path}/lookup`, search);
  }
}
