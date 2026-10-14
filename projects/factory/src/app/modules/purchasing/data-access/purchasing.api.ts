import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { LookupItem, ObjectId } from '../../../core/models/erp.models';
import {
  CancelOrderPayload,
  GoodsReceiptEnums,
  GoodsReceiptPayload,
  GoodsReceiptRow,
  Labelled,
  OutstandingRow,
  PartnerLookup,
  PartnerPayload,
  PartnerRow,
  PurchaseOrderEnums,
  PurchaseOrderPayload,
  PurchaseOrderRow,
  ReverseReceiptPayload,
  SupplierQualityRow,
} from './purchasing.models';

/**
 * Trading partners — `apps/erp/src/modules/purchasing/partners`.
 *
 * One resource for suppliers and customers, matching the server: a partner is
 * routinely both in this trade, and two clients would be two halves of one
 * company free to disagree.
 */
@Injectable({ providedIn: 'root' })
export class PartnersApi extends ErpResource<PartnerRow, PartnerPayload> {
  static readonly PATH = 'partners';
  readonly path = PartnersApi.PATH;

  /**
   * The picker, **scoped by role**.
   *
   * Always pass a scope. The lookup is capped at 50 rows server-side, so
   * filtering the result instead would let customers consume the slots and hide
   * the suppliers the caller asked for — and passing it is what keeps a picker
   * from offering a choice the save would reject (`partnerNotSupplier`).
   */
  override lookup(
    search?: string,
    scope: { isSupplier?: boolean; isCustomer?: boolean } = {},
  ): Observable<PartnerLookup[]> {
    return this.api.lookup<PartnerLookup>(`${this.path}/lookup`, search, {
      ...(scope.isSupplier ? { isSupplier: true } : {}),
      ...(scope.isCustomer ? { isCustomer: true } : {}),
    });
  }

  /** Convenience for the purchase-order and goods-receipt forms. */
  suppliers(search?: string): Observable<PartnerLookup[]> {
    return this.lookup(search, { isSupplier: true });
  }

  /** Convenience for phase 7's sales forms. */
  customers(search?: string): Observable<PartnerLookup[]> {
    return this.lookup(search, { isCustomer: true });
  }

  /**
   * Soft-deleted partners, labelled for the shared deleted-records screen.
   *
   * A partner's `name` IS a string, so this only widens the type — but the
   * override is kept for symmetry with the other two, where the label has to be
   * built.
   */
  override deleted(
    query?: ListQuery,
  ): Observable<Paginated<Labelled<PartnerRow>>> {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: (page.items ?? []).map((row) => ({ ...row, name: row.name })),
      })),
    );
  }
}

/**
 * Purchase orders — `apps/erp/src/modules/purchasing/purchase-orders`.
 *
 * `approve` and `cancel` are guarded by `erp_purchase_orders:approve`, separately
 * from `update`: a receipt may only be booked against an approved order, so
 * approving commits the factory to a price.
 */
@Injectable({ providedIn: 'root' })
export class PurchaseOrdersApi extends ErpResource<
  PurchaseOrderRow,
  PurchaseOrderPayload
> {
  static readonly PATH = 'purchase-orders';
  readonly path = PurchaseOrdersApi.PATH;

  enums(): Observable<PurchaseOrderEnums> {
    return this.api.get<PurchaseOrderEnums>(`${this.path}/enums`);
  }

  /** Commits the order to the supplier. Receipts may be booked after this. */
  approve(id: ObjectId): Observable<PurchaseOrderRow> {
    return this.api.post<PurchaseOrderRow>(`${this.path}/${id}/approve`, {});
  }

  /** Refused once anything has been received — the material is in the yard. */
  cancel(
    id: ObjectId,
    payload: CancelOrderPayload = {},
  ): Observable<PurchaseOrderRow> {
    return this.api.post<PurchaseOrderRow>(`${this.path}/${id}/cancel`, payload);
  }

  /**
   * Rebuilds the received quantities from the posted receipts.
   *
   * Normally automatic. Exposed because it is idempotent — offer it as a repair
   * action on an order whose figures look wrong; calling it twice changes
   * nothing.
   */
  recalculate(id: ObjectId): Observable<PurchaseOrderRow> {
    return this.api.post<PurchaseOrderRow>(
      `${this.path}/${id}/recalculate`,
      {},
    );
  }

  /**
   * What is on order and not yet delivered, per item.
   *
   * Belongs beside stock on hand: 40 tons in the yard is a shortage if nothing
   * is coming and a surplus if 200 are due tomorrow.
   */
  outstanding(): Observable<OutstandingRow[]> {
    return this.api.get<OutstandingRow[]>(`${this.path}/outstanding`);
  }

  /** Labelled for the shared deleted-records screen — an order has no `name`. */
  override deleted(
    query?: ListQuery,
  ): Observable<Paginated<Labelled<PurchaseOrderRow>>> {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: (page.items ?? []).map((row) => ({
          ...row,
          name: row.partner?.name ?? row.code,
        })),
      })),
    );
  }
}

/**
 * Goods receipts — `apps/erp/src/modules/purchasing/goods-receipts`.
 *
 * `post` is a separate grant from `create`: weighing a truck at the gate and
 * committing the load to the ledger are routinely two people.
 */
@Injectable({ providedIn: 'root' })
export class GoodsReceiptsApi extends ErpResource<
  GoodsReceiptRow,
  GoodsReceiptPayload
> {
  static readonly PATH = 'goods-receipts';
  readonly path = GoodsReceiptsApi.PATH;

  enums(): Observable<GoodsReceiptEnums> {
    return this.api.get<GoodsReceiptEnums>(`${this.path}/enums`);
  }

  /**
   * Books the load into stock.
   *
   * One call, four effects: creates a lot per tracked line, posts one stock
   * movement through the ledger's own door, marks the receipt posted, and
   * recomputes the order. The interesting errors all surface here —
   * `weighbridgeNetMismatch`, `receiptQuantityOverrun`, `orderNotApproved` — and
   * **a failure leaves the receipt a draft**, so a retry is safe.
   */
  post(id: ObjectId): Observable<GoodsReceiptRow> {
    return this.api.post<GoodsReceiptRow>(`${this.path}/${id}/post`, {});
  }

  /**
   * Un-receives the load.
   *
   * Reverses the stock movement — both movements stay in the ledger, because
   * they net to zero only together — and puts the order back to awaiting the
   * quantity. The receipt keeps its row.
   */
  reverse(
    id: ObjectId,
    payload: ReverseReceiptPayload = {},
  ): Observable<GoodsReceiptRow> {
    return this.api.post<GoodsReceiptRow>(`${this.path}/${id}/reverse`, payload);
  }

  /**
   * A supplier's quality record: received, deducted, rejected, accepted.
   *
   * The report the deduction/rejection split exists to make possible.
   * `rejectionRate` is computed server-side — **do not recompute it**, so every
   * screen shows the same number.
   */
  supplierQuality(
    query: { from?: string; to?: string } = {},
  ): Observable<SupplierQualityRow[]> {
    return this.api.query<SupplierQualityRow[]>(
      `${this.path}/supplier-quality`,
      { ...query },
    );
  }

  /**
   * The receipts a purchase invoice may bill for: this supplier's, and POSTED.
   *
   * ## The scope goes in the QUERY, never on the result
   *
   * A `/lookup` is capped at 50 rows server-side, so filtering the answer
   * afterwards would silently drop receipts past the cap — a supplier with a
   * busy month would simply stop appearing to have some of its deliveries.
   *
   * ## And it is fetched here rather than registered under `api_urls`
   *
   * A registered url is static; this scope follows the supplier picked on the
   * form. That is the case the convention names as the exception.
   *
   * Both scopes decide whether the picker can offer a choice the save would
   * then reject: the server refuses a receipt that is not posted, and one
   * belonging to another supplier.
   */
  invoiceable(partnerId: ObjectId): Observable<LookupItem[]> {
    return this.api.lookup<LookupItem>(`${this.path}/lookup`, undefined, {
      partnerId: String(partnerId),
      receiptStatus: 'posted',
    });
  }

  /** Labelled for the shared deleted-records screen. */
  override deleted(
    query?: ListQuery,
  ): Observable<Paginated<Labelled<GoodsReceiptRow>>> {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: (page.items ?? []).map((row) => ({
          ...row,
          name: row.partner?.name ?? row.code,
        })),
      })),
    );
  }
}

