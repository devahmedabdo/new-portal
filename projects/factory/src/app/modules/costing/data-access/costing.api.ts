import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ListQuery } from '@space/core-http';
import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  CostPerUnitRow,
  CostSheetEnums,
  CostSheetPayload,
  CostSheetRow,
  ProcessPayload,
  VarianceRow,
} from './costing.models';

/** Cost sheets — `apps/erp/src/modules/costing/cost-sheets`. */
@Injectable({ providedIn: 'root' })
export class CostSheetsApi extends ErpResource<CostSheetRow, CostSheetPayload> {
  static readonly PATH = 'cost-sheets';
  readonly path = CostSheetsApi.PATH;

  enums(): Observable<CostSheetEnums> {
    return this.api.get<CostSheetEnums>(`${this.path}/enums`);
  }

  /**
   * Runs the arithmetic, replacing every line wholesale.
   *
   * Freely re-runnable while the sheet is a draft — a sheet drawn before the
   * last run posted is fixed by pressing it again — so the screen offers it as
   * a normal repeatable action rather than something to be careful with.
   */
  process(id: ObjectId, body: ProcessPayload = {}): Observable<CostSheetRow> {
    return this.api.post<CostSheetRow>(`${this.path}/${id}/process`, body);
  }

  /** Signs it. The figures freeze and the sheet becomes immutable. */
  approve(id: ObjectId): Observable<CostSheetRow> {
    return this.api.post<CostSheetRow>(`${this.path}/${id}/approve`, {});
  }

  /**
   * Cost per unit by product, over a range.
   *
   * Approved sheets only, and the average is **weighted by output** — any
   * secondary figure computed from these rows must be weighted the same way.
   */
  costPerUnit(range: {
    from?: string;
    to?: string;
    productId?: ObjectId;
  } = {}): Observable<CostPerUnitRow[]> {
    return this.api.get<CostPerUnitRow[]>(
      `${this.path}/reports/cost-per-unit${this.query(range)}`,
    );
  }

  /** Where the overrun came from — the component types are the vocabulary. */
  variance(range: { from?: string; to?: string } = {}): Observable<VarianceRow[]> {
    return this.api.get<VarianceRow[]>(
      `${this.path}/reports/variance${this.query(range)}`,
    );
  }

  private query(range: Record<string, string | undefined>): string {
    const parts = Object.entries(range)
      .filter(([, value]) => Boolean(value))
      .map(([key, value]) => `${key}=${encodeURIComponent(String(value))}`);
    return parts.length ? `?${parts.join('&')}` : '';
  }
}

/**
 * The restore queue's shape: the shared screen renders `code` + `name`.
 *
 * A deleted cost sheet is recognised by the ORDER it costed — its own code is a
 * counter, and two of them side by side would be indistinguishable.
 */
@Injectable({ providedIn: 'root' })
export class CostSheetsDeletedApi extends CostSheetsApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: (row as any).productionOrder?.code ?? row.code,
        })),
      })),
    );
  }
}
