import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery } from '@space/core-http';

import { ObjectId } from '../../../core/models/erp.models';
import { ErpResource } from '../../../core/services/erp-resource';
import {
  Labelled,
  ReverseTransferPayload,
  TransferPayload,
  TransferRow,
  TreasuryAccountLookup,
  TreasuryAccountPayload,
  TreasuryAccountRow,
} from './treasury.models';

/**
 * `apps/erp/src/modules/treasury/treasury-accounts`.
 *
 * **There is deliberately no `balance()` here**, because the server has no such
 * endpoint: what a till holds is the sum of the vouchers that touched it, the
 * same rule stock on hand follows. A single till's statement is
 * `GET /payments?treasuryAccountId=…` plus that account's transfers — two lists
 * this app already has.
 */
@Injectable({ providedIn: 'root' })
export class TreasuryAccountsApi extends ErpResource<
  TreasuryAccountRow,
  TreasuryAccountPayload
> {
  static readonly PATH = 'treasury-accounts';
  readonly path = TreasuryAccountsApi.PATH;

  /**
   * The two pickers on the transfer form.
   *
   * `/lookup` rather than the list, and NOT through `<sa-select api="…">`: the
   * repository declares `meta_fields: ['code', 'treasuryType', 'currencyCode']`,
   * so each row carries the currency — which is what the destination picker has
   * to scope by, and what a plain label could not express.
   *
   * Its `default_filter` is `isActive: true`, so a deactivated till is never
   * offered. That scoping lives on the server for the reason every other one
   * does: a picker offering one would be offering a save the service refuses
   * (`treasuryAccountInactive`).
   */
  override lookup(search?: string): Observable<TreasuryAccountLookup[]> {
    return this.api.lookup<TreasuryAccountLookup>(`${this.path}/lookup`, search);
  }
}

/**
 * `apps/erp/src/modules/treasury/treasury-transfers`.
 *
 * `post` commits the movement and `reverse` undoes it with an equal and
 * opposite transfer — never a delete. **Both rows stay**, and both count: they
 * net to zero only if both are summed.
 */
@Injectable({ providedIn: 'root' })
export class TransfersApi extends ErpResource<TransferRow, TransferPayload> {
  static readonly PATH = 'treasury-transfers';
  readonly path = TransfersApi.PATH;

  /** Commits it to the books (`erp_treasury_transfers:post`). */
  post(id: ObjectId): Observable<TransferRow> {
    return this.api.post<TransferRow>(`${this.path}/${id}/post`, {});
  }

  /**
   * Undoes a posted transfer.
   *
   * **Returns the REVERSING transfer, not the original** — so a caller that
   * navigates to the result lands on the new document, and one that reloads the
   * original has to reload it explicitly.
   */
  reverse(
    id: ObjectId,
    body: ReverseTransferPayload = {},
  ): Observable<TransferRow> {
    return this.api.post<TransferRow>(`${this.path}/${id}/reverse`, body);
  }
}

/**
 * Soft-deleted transfers.
 *
 * The shared restore screen requires a `name` on every row and a transfer has
 * none — its identity is a code and two accounts — so one is supplied here and
 * the return type widened with it. Mapping the value without widening leaves
 * the route's `api:` assignment failing to compile, which is how it presents.
 */
@Injectable({ providedIn: 'root' })
export class TransfersDeletedApi extends TransfersApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map(
          (row): Labelled<TransferRow> => ({
            ...row,
            // What somebody restoring a mis-keyed transfer would recognise it
            // by: where the money went, then the code.
            name:
              row.fromTreasuryAccount?.code && row.toTreasuryAccount?.code
                ? `${row.fromTreasuryAccount.code} → ${row.toTreasuryAccount.code}`
                : row.code,
          }),
        ),
      })),
    );
  }
}
