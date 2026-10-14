import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  CutPlan,
  CuttingOrderEnums,
  CuttingOrderPayload,
  CuttingOrderRow,
  CuttingPatternPayload,
  CuttingPatternRow,
} from './slitting.models';

/** The named patterns — `apps/erp/src/modules/slitting/cutting-patterns`. */
@Injectable({ providedIn: 'root' })
export class CuttingPatternsApi extends ErpResource<
  CuttingPatternRow,
  CuttingPatternPayload
> {
  static readonly PATH = 'cutting-patterns';
  readonly path = CuttingPatternsApi.PATH;
}

/**
 * The cuts — `apps/erp/src/modules/slitting/cutting-orders`.
 *
 * `plan()` is the call an operator standing at the slitter makes: does this
 * pattern fit that reel, and what comes off it — answered without writing a
 * document. It reports a NEGATIVE trim when it does not fit, which is more
 * useful than a clamped zero and a refusal later.
 */
@Injectable({ providedIn: 'root' })
export class CuttingOrdersApi extends ErpResource<
  CuttingOrderRow,
  CuttingOrderPayload
> {
  static readonly PATH = 'cutting-orders';
  readonly path = CuttingOrdersApi.PATH;

  enums(): Observable<CuttingOrderEnums> {
    return this.api.get<CuttingOrderEnums>(`${this.path}/enums`);
  }

  plan(cuttingPatternId: ObjectId, parentLotId: ObjectId): Observable<CutPlan> {
    return this.api.get<CutPlan>(
      `${this.path}/plan?cuttingPatternId=${cuttingPatternId}&parentLotId=${parentLotId}`,
    );
  }

  /** What a jumbo was cut into — the forward trace, one hop. */
  forParent(lotId: ObjectId): Observable<CuttingOrderRow[]> {
    return this.api.get<CuttingOrderRow[]>(`${this.path}/for-parent/${lotId}`);
  }

  /** The jumbo leaves, the rolls come into existence. */
  post(id: ObjectId): Observable<CuttingOrderRow> {
    return this.api.post<CuttingOrderRow>(`${this.path}/${id}/post`, {});
  }

  reverse(id: ObjectId): Observable<CuttingOrderRow> {
    return this.api.post<CuttingOrderRow>(`${this.path}/${id}/reverse`, {});
  }
}

/**
 * The restore queue's shape: the shared screen renders `code` + `name`, and a
 * cutting order is known by its code and the reel it cut.
 *
 * The journal's adapter again — one field mapped for one consumer.
 */
@Injectable({ providedIn: 'root' })
export class CuttingOrdersDeletedApi extends CuttingOrdersApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).parentLot?.code ?? row.code,
        })),
      })),
    );
  }
}
