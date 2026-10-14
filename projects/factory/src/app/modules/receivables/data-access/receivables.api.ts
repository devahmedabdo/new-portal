import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery } from '@space/core-http';

import { ObjectId } from '../../../core/models/erp.models';
import { ErpResource } from '../../../core/services/erp-resource';
import {
  OutstandingRow,
  PaymentPayload,
  PaymentRow,
  PurchaseInvoicePayload,
  PurchaseInvoiceRow,
  SalesInvoicePayload,
  SalesInvoiceRow,
} from './receivables.models';

/**
 * The three documents share `post` and `cancel`, so the shape is written once.
 *
 * `post` commits to the books and `cancel` undoes it with a **reversing
 * entry** — never a delete. The books keep both rows, because an accounting
 * record is what was reported and "this was wrong, here is the correction" is
 * the honest version of that.
 */
abstract class PostableResource<TRow, TPayload> extends ErpResource<
  TRow,
  TPayload
> {
  /** Commits it (`<module>:post`). A failed posting fails the whole call. */
  post(id: ObjectId): Observable<TRow> {
    return this.api.post<TRow>(`${this.path}/${id}/post`, {});
  }

  /** Reverses it (`<module>:post`). Refused while payments stand against it. */
  cancel(id: ObjectId): Observable<TRow> {
    return this.api.post<TRow>(`${this.path}/${id}/cancel`, {});
  }
}

/** `apps/erp/src/modules/receivables/purchase-invoices`. */
@Injectable({ providedIn: 'root' })
export class PurchaseInvoicesApi extends PostableResource<
  PurchaseInvoiceRow,
  PurchaseInvoicePayload
> {
  static readonly PATH = 'purchase-invoices';
  readonly path = PurchaseInvoicesApi.PATH;

  /**
   * What the factory still owes — the payables aging screen.
   *
   * Computed in the database, and it already excludes an invoice settled to the
   * last piastre: a rounding crumb is not a debt. Do not filter it again
   * client-side with a different threshold, or the list and the report disagree.
   */
  outstanding(params: { partnerId?: ObjectId; asOf?: string } = {}) {
    const query = new URLSearchParams();
    if (params.partnerId) query.set('partnerId', String(params.partnerId));
    if (params.asOf) query.set('asOf', params.asOf);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.api.get<OutstandingRow[]>(`${this.path}/outstanding${suffix}`);
  }
}

/** Soft-deleted purchase invoices, for the shared restore screen. */
@Injectable({ providedIn: 'root' })
export class PurchaseInvoicesDeletedApi extends PurchaseInvoicesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          // Named by the SUPPLIER's number, not ours: that is what somebody
          // deleting a mis-keyed invoice would recognise it by.
          name: `${(row as PurchaseInvoiceRow).supplierInvoiceNo ?? row.code}`,
        })),
      })),
    );
  }
}

/** `apps/erp/src/modules/receivables/sales-invoices`. */
@Injectable({ providedIn: 'root' })
export class SalesInvoicesApi extends PostableResource<
  SalesInvoiceRow,
  SalesInvoicePayload
> {
  static readonly PATH = 'sales-invoices';
  readonly path = SalesInvoicesApi.PATH;

  /** What customers still owe — the receivables aging screen. */
  outstanding(params: { partnerId?: ObjectId; asOf?: string } = {}) {
    const query = new URLSearchParams();
    if (params.partnerId) query.set('partnerId', String(params.partnerId));
    if (params.asOf) query.set('asOf', params.asOf);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.api.get<OutstandingRow[]>(`${this.path}/outstanding${suffix}`);
  }
}

/** Soft-deleted sales invoices. */
@Injectable({ providedIn: 'root' })
export class SalesInvoicesDeletedApi extends SalesInvoicesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({ ...row, name: row.code })),
      })),
    );
  }
}

/** `apps/erp/src/modules/receivables/payments`. */
@Injectable({ providedIn: 'root' })
export class PaymentsApi extends PostableResource<PaymentRow, PaymentPayload> {
  static readonly PATH = 'payments';
  readonly path = PaymentsApi.PATH;
}

/** Soft-deleted payments. */
@Injectable({ providedIn: 'root' })
export class PaymentsDeletedApi extends PaymentsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          // A payment has no name; the instrument number is what identifies it
          // at the bank, and the code is the fallback.
          name: (row as PaymentRow).instrumentNo || row.code,
        })),
      })),
    );
  }
}
