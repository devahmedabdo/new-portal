import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import {
  ItemCategoryPayload,
  ItemCategoryRow,
  ItemEnums,
  ItemPayload,
  ItemRow,
  UnitLookup,
  UnitPayload,
  UnitRow,
  UomDimension,
  WarehousePayload,
  WarehouseRow,
  WarehouseType,
} from './inventory.models';

/** `apps/erp/src/modules/inventory/units`. */
@Injectable({ providedIn: 'root' })
export class UnitsApi extends ErpResource<UnitRow, UnitPayload> {
  static readonly PATH = 'units';
  readonly path = UnitsApi.PATH;

  /**
   * The dimensions a unit may measure. Fetched rather than hardcoded so a
   * dimension added on the server appears without a frontend release.
   */
  dimensions(): Observable<UomDimension[]> {
    return this.api.get<UomDimension[]>(`${this.path}/dimensions`);
  }

  /**
   * The typed lookup. `dimension` and `precision` come back on every row, which
   * is what lets the item form filter its purchase and sales pickers to the
   * base unit dimension instead of letting the server reject the combination.
   */
  override lookup(search?: string): Observable<UnitLookup[]> {
    return this.api.lookup<UnitLookup>(`${this.path}/lookup`, search);
  }

  /**
   * The base unit of a dimension, if one exists yet.
   *
   * The unit form needs this before it can decide anything: a dimension with no
   * base rejects every non-base unit, and a dimension that has one rejects a
   * second. Asking first turns both 422s into a disabled control.
   */
  baseFor(dimension: UomDimension): Observable<UnitRow | null> {
    return this.api
      .list<UnitRow>(this.path, { limit: 1, columns: { dimension, isBase: 'true' } })
      .pipe(map((page) => page.items[0] ?? null));
  }
}

/** `apps/erp/src/modules/inventory/item-categories`. */
@Injectable({ providedIn: 'root' })
export class ItemCategoriesApi extends ErpResource<ItemCategoryRow, ItemCategoryPayload> {
  static readonly PATH = 'item-categories';
  readonly path = ItemCategoriesApi.PATH;
}

/** `apps/erp/src/modules/inventory/items`. */
@Injectable({ providedIn: 'root' })
export class ItemsApi extends ErpResource<ItemRow, ItemPayload> {
  static readonly PATH = 'items';
  readonly path = ItemsApi.PATH;

  /** The `type` and `tracking` vocabularies, for the item form selects. */
  enums(): Observable<ItemEnums> {
    return this.api.get<ItemEnums>(`${this.path}/enums`);
  }

  /**
   * Every item in one category. Call it BEFORE offering to delete a category:
   * `categoryId` is required on every item, so the server refuses while any
   * remain, and showing which ones is more useful than the refusal message.
   */
  byCategory(categoryId: ObjectId, query?: ListQuery): Observable<Paginated<ItemRow>> {
    return this.list({ ...query, columns: { ...query?.columns, categoryId } });
  }

  /**
   * Items anchored on one unit. Only the BASE-unit role is filterable server
   * side — purchase and sales units are not — so this undercounts the true
   * reference count a delete is refused on. Used to show examples, never to
   * decide whether the delete would succeed.
   */
  byBaseUnit(baseUomId: ObjectId, query?: ListQuery): Observable<Paginated<ItemRow>> {
    return this.list({ ...query, columns: { ...query?.columns, baseUomId } });
  }
}

/** `apps/erp/src/modules/inventory/warehouses`. */
@Injectable({ providedIn: 'root' })
export class WarehousesApi extends ErpResource<WarehouseRow, WarehousePayload> {
  static readonly PATH = 'warehouses';
  readonly path = WarehousesApi.PATH;

  /** The warehouse kinds, for the form select. */
  types(): Observable<WarehouseType[]> {
    return this.api.get<WarehouseType[]>(`${this.path}/types`);
  }

  /**
   * Promote this warehouse to the default (`PATCH /:id/set-default`).
   *
   * The server demotes the previous default itself, after the write succeeds,
   * so there is nothing to clear here — but ANOTHER row changed, which is why
   * every caller refetches the list rather than patching the one row.
   */
  setDefault(id: ObjectId): Observable<WarehouseRow> {
    return this.api.patch<WarehouseRow>(`${this.path}/${id}/set-default`, {});
  }

  /**
   * Flip `isActive` (`PATCH /:id/activate` | `/deactivate`).
   *
   * Separate from soft-delete: a deactivated warehouse drops out of `/lookup`
   * while its records stay readable, whereas a deleted one is hidden entirely.
   */
  setActive(id: ObjectId, isActive: boolean): Observable<WarehouseRow> {
    const action = isActive ? 'activate' : 'deactivate';
    return this.api.patch<WarehouseRow>(`${this.path}/${id}/${action}`, {});
  }
}
