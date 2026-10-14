import { Injectable, inject } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { ApiService } from '../../../core/services/api.service';
import { ObjectId } from '../../../core/models/erp.models';
import {
  ItemLedgerQuery,
  ItemLedgerResult,
  Labelled,
  LotTrace,
  MovementSummaryResult,
  ReverseMovementPayload,
  StockLotEnums,
  StockLotPayload,
  StockLotRow,
  StockLotUpdatePayload,
  StockMovementEnums,
  StockMovementPayload,
  StockMovementRow,
  StockOnHandQuery,
  StockOnHandResult,
  StockValuation,
} from './stock.models';

/**
 * The stock ledger — `apps/erp/src/modules/inventory/stock-movements`.
 *
 * `post` and `reverse` are the two calls that are not CRUD, and both are guarded
 * by `erp_stock_movements:post`, which is a **separate grant from `create`**:
 * keying a truck ticket at the weighbridge and committing it to the ledger are
 * routinely two people. A screen must hide those buttons when the user lacks it
 * even though they can create, or the primary action 403s.
 */
@Injectable({ providedIn: 'root' })
export class StockMovementsApi extends ErpResource<
  StockMovementRow,
  StockMovementPayload
> {
  static readonly PATH = 'stock-movements';
  readonly path = StockMovementsApi.PATH;

  /**
   * Types, statuses, directions and sources — fetched rather than hardcoded so a
   * value added on the server appears without a frontend release.
   */
  enums(): Observable<StockMovementEnums> {
    return this.api.get<StockMovementEnums>(`${this.path}/enums`);
  }

  /**
   * The soft-deleted movements, labelled for the shared deleted-records screen.
   *
   * That screen renders a `name` on every row, and a movement has none — its
   * identity is a code and a description. Rather than widen the shared type or
   * teach it about movements, the label is supplied here, which is the one place
   * that knows what a movement is called.
   */
  override deleted(
    query?: ListQuery,
  ): Observable<Paginated<Labelled<StockMovementRow>>> {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: (page.items ?? []).map((row) => ({
          ...row,
          name: row.description ?? row.code,
        })),
      })),
    );
  }

  /**
   * Commits the movement to the ledger.
   *
   * Everything is re-validated server-side at this point, not trusted from the
   * draft — a draft keyed last week may name a reel that has since been consumed
   * or rejected. So this is the call that produces the interesting errors:
   * `insufficientStock`, `transferNotBalanced`, `lotRejected`,
   * `inventoryAccountsIncomplete`. See the module's FRONTEND.md for the table.
   *
   * **A failed post leaves the movement a draft** — nothing is half-applied, so
   * a retry after fixing the cause is safe.
   */
  post(id: ObjectId): Observable<StockMovementRow> {
    return this.api.post<StockMovementRow>(`${this.path}/${id}/post`, {});
  }

  /**
   * Undoes a posted movement with an equal and opposite one.
   *
   * Returns the **reversing** movement, not the original. The original keeps its
   * row with `movementStatus: 'reversed'`, and **both count** — they net to zero
   * only if both are shown. A screen that filters its own display to `posted`
   * renders the reversal alone and appears to report negative stock.
   */
  reverse(
    id: ObjectId,
    payload: ReverseMovementPayload = {},
  ): Observable<StockMovementRow> {
    return this.api.post<StockMovementRow>(`${this.path}/${id}/reverse`, payload);
  }
}

/**
 * Lots and reels — `apps/erp/src/modules/inventory/stock-lots`.
 *
 * A lot is an **identity, not a balance**: `remainingQuantity`, `stockValue` and
 * `isConsumed` are attached by the server on read and are not columns, so they
 * cannot be filtered or sorted on.
 */
@Injectable({ providedIn: 'root' })
export class StockLotsApi extends ErpResource<StockLotRow, StockLotPayload> {
  static readonly PATH = 'stock-lots';
  readonly path = StockLotsApi.PATH;

  enums(): Observable<StockLotEnums> {
    return this.api.get<StockLotEnums>(`${this.path}/enums`);
  }

  /**
   * The lots made FROM a given lot — the rolls a jumbo was slit into.
   *
   * This is the trace graph's downward hop as a plain list, which is what
   * printing a pallet of labels needs: `/trace` returns one hop with the
   * parents and the movements attached, and a label sheet wants none of that.
   *
   * A reel is slit once, so for a cutting order this is exactly its own rolls.
   */
  children(parentLotId: ObjectId, query?: ListQuery): Observable<Paginated<StockLotRow>> {
    return this.list({
      ...query,
      columns: { ...query?.columns, parentLotIds: parentLotId },
    });
  }

  /**
   * The soft-deleted lots, labelled for the shared deleted-records screen.
   *
   * Same shim as the movements: a lot has a code and an item, not a `name`.
   * The item name is the useful label — a reel number alone does not say what
   * the reel was.
   */
  override deleted(
    query?: ListQuery,
  ): Observable<Paginated<Labelled<StockLotRow>>> {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: (page.items ?? []).map((row) => ({
          ...row,
          name: row.item?.name ?? row.code,
        })),
      })),
    );
  }

  /**
   * PATCH takes a narrower payload than POST.
   *
   * Overridden for the type alone — the identity fields are immutable and the
   * server strips them, so a form that offers them is offering something that
   * silently does nothing.
   */
  override update(
    id: ObjectId,
    payload: StockLotUpdatePayload,
  ): Observable<StockLotRow> {
    return this.api.patch<StockLotRow>(`${this.path}/${id}`, payload);
  }

  /**
   * Candidate lots for an issue — **this is what a movement form should use**,
   * not the plain list.
   *
   * Returns an array, oldest first (FIFO: the oldest parcel should move next),
   * with consumed lots already excluded. `requireApproved` restricts to
   * `approved`; the default excludes only `rejected`, which is what a rework
   * order wants.
   */
  available(options: {
    itemId: ObjectId;
    warehouseId?: ObjectId;
    requireApproved?: boolean;
  }): Observable<StockLotRow[]> {
    return this.api.query<StockLotRow[]>(`${this.path}/available`, {
      itemId: options.itemId,
      warehouseId: options.warehouseId,
      requireApproved: options.requireApproved,
    });
  }

  /**
   * The barcode scan: one string in, one lot with its balances out.
   *
   * A GET with the code in the path so a scanner gun — which types a string and
   * presses enter — can drive it from a plain URL. `encodeURIComponent` because
   * a barcode is user input and may carry a slash.
   */
  scan(barcode: string): Observable<StockLotRow> {
    return this.api.get<StockLotRow>(
      `${this.path}/scan/${encodeURIComponent(barcode.trim())}`,
    );
  }

  /**
   * Where a lot came from and what came out of it — **one hop each way**.
   *
   * The screen walks the chain; call this again on a parent to go further back.
   * That bound is deliberate on the server, so a pathological ancestry cannot
   * turn one request into unbounded recursion.
   */
  trace(id: ObjectId): Observable<LotTrace> {
    return this.api.get<LotTrace>(`${this.path}/${id}/trace`);
  }
}

/**
 * Everything read off the ledger —
 * `apps/erp/src/modules/inventory/stock-reports`.
 *
 * All four endpoints are guarded by **`erp_stock_movements:view`**, not a code
 * of their own: a report is a reading of the movements, and somebody who may see
 * the ledger may see its totals.
 *
 * Nothing here is cached, server-side or client-side. Every figure is an
 * aggregation, so `asOf` costs what today costs — and a cached balance would be
 * a stored balance with a TTL, wrong for an unpredictable window and invisible
 * while it is. **Refetch on navigation.**
 */
@Injectable({ providedIn: 'root' })
export class StockReportsApi {
  private static readonly PATH = 'stock-reports';

  private readonly api = inject(ApiService);

  private path(segment: string): string {
    return `${StockReportsApi.PATH}/${segment}`;
  }

  /** Stock on hand — quantity, value and moving average, optionally as of a date. */
  onHand(query: StockOnHandQuery = {}): Observable<StockOnHandResult> {
    return this.api.query<StockOnHandResult>(this.path('on-hand'), {
      ...query,
    });
  }

  /**
   * One item's history with a running balance.
   *
   * `openingBalance` is the figure before `from`, and it is why the first row's
   * balance is not just its own quantity — render it as a labelled first row.
   */
  ledger(query: ItemLedgerQuery): Observable<ItemLedgerResult> {
    return this.api.query<ItemLedgerResult>(this.path('ledger'), { ...query });
  }

  /** What the next issue of an item will be priced at. A preview, not a record. */
  valuation(query: {
    itemId: ObjectId;
    warehouseId?: ObjectId;
    asOf?: string;
  }): Observable<StockValuation> {
    return this.api.query<StockValuation>(this.path('valuation'), { ...query });
  }

  /**
   * Movement value by type over a range.
   *
   * Also the reconciliation against the inventory accounts: receipts less issues
   * over a period should equal the movement on the inventory asset account for
   * the same period.
   */
  summary(query: { from?: string; to?: string } = {}): Observable<MovementSummaryResult> {
    return this.api.query<MovementSummaryResult>(this.path('summary'), { ...query });
  }
}
