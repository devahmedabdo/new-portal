import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  ProductionOrderEnums,
  ProductionOrderPayload,
  ProductionOrderRow,
  ProductionPlan,
  ProductionRunEnums,
  ProductionRunPayload,
  ProductionRunRow,
  ProductionRunSheet,
} from './production.models';

/**
 * Production orders — `apps/erp/src/modules/production/production-orders`.
 *
 * `release` and `cancel` are guarded by `:approve`, not `:update`: committing the
 * line to a batch is not the same authority as planning one. `recalculate` is
 * exposed because it is idempotent and repairs a gap rather than creating one.
 */
@Injectable({ providedIn: 'root' })
export class ProductionOrdersApi extends ErpResource<
  ProductionOrderRow,
  ProductionOrderPayload
> {
  static readonly PATH = 'production-orders';
  readonly path = ProductionOrdersApi.PATH;

  enums(): Observable<ProductionOrderEnums> {
    return this.api.get<ProductionOrderEnums>(`${this.path}/enums`);
  }

  /**
   * The recipe scaled to this order's target.
   *
   * `null` when the order has no recipe — a trial or repair job — which is a
   * legitimate state and must render as "no recipe", not as a failure.
   */
  plan(id: ObjectId): Observable<ProductionPlan | null> {
    return this.api.get<ProductionPlan | null>(`${this.path}/${id}/plan`);
  }

  release(id: ObjectId): Observable<ProductionOrderRow> {
    return this.api.post<ProductionOrderRow>(`${this.path}/${id}/release`, {});
  }

  cancel(id: ObjectId): Observable<ProductionOrderRow> {
    return this.api.post<ProductionOrderRow>(`${this.path}/${id}/cancel`, {});
  }

  recalculate(id: ObjectId): Observable<ProductionOrderRow> {
    return this.api.post<ProductionOrderRow>(`${this.path}/${id}/recalculate`, {});
  }
}

/**
 * Production runs — `apps/erp/src/modules/production/production-runs`.
 *
 * `sheet()` is the call a run screen makes: the run **with** the stage
 * declaration that shapes it. Fetching the two separately is two round trips to
 * draw one form, and hard-coding the form throws away the whole of phase 3.
 */
@Injectable({ providedIn: 'root' })
export class ProductionRunsApi extends ErpResource<
  ProductionRunRow,
  ProductionRunPayload
> {
  static readonly PATH = 'production-runs';
  readonly path = ProductionRunsApi.PATH;

  enums(): Observable<ProductionRunEnums> {
    return this.api.get<ProductionRunEnums>(`${this.path}/enums`);
  }

  sheet(id: ObjectId): Observable<ProductionRunSheet> {
    return this.api.get<ProductionRunSheet>(`${this.path}/${id}/sheet`);
  }

  /** Material leaves the store and a reel comes into existence. */
  post(id: ObjectId): Observable<ProductionRunRow> {
    return this.api.post<ProductionRunRow>(`${this.path}/${id}/post`, {});
  }

  /** Reverses what it moved. The run stays, marked `reversed`. */
  reverse(id: ObjectId): Observable<ProductionRunRow> {
    return this.api.post<ProductionRunRow>(`${this.path}/${id}/reverse`, {});
  }
}

/**
 * The order's restore queue, in the shape the shared screen reads.
 *
 * That screen renders `code` + `name` for every module, and a production order
 * has no name — it is identified by its code and its product. Rather than
 * bending the row type every other screen reads, this adapter maps one field for
 * one consumer, exactly as the journal's does.
 *
 * Registered only on the `/production/production-orders/deleted` route.
 */
@Injectable({ providedIn: 'root' })
export class ProductionOrdersDeletedApi extends ProductionOrdersApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).product?.name ?? row.code,
        })),
      })),
    );
  }
}

/** The same adapter for runs, which are identified by code and stage. */
@Injectable({ providedIn: 'root' })
export class ProductionRunsDeletedApi extends ProductionRunsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).productionStage?.name ?? row.code,
        })),
      })),
    );
  }
}
