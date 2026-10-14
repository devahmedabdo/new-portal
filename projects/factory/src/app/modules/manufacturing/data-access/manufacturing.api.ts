import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';

import { ErpResource } from '../../../core/services/erp-resource';
import { LookupItem, ObjectId } from '../../../core/models/erp.models';
import {
  ActivateRecipePayload,
  CostComponentEnums,
  CostComponentPayload,
  CostComponentRow,
  MachineEnums,
  MachinePayload,
  MachineRow,
  ProductionLinePayload,
  ProductionLineRow,
  ProductionStagePayload,
  ProductionStageRow,
  QualityParameterEnums,
  QualityParameterPayload,
  QualityParameterRow,
  RecipeEnums,
  RecipePayload,
  RecipePlan,
  RecipeRow,
  StageEnums,
  WasteTypeEnums,
  WasteTypePayload,
  WasteTypeRow,
} from './manufacturing.models';

/** `apps/erp/src/modules/manufacturing/production-lines`. */
@Injectable({ providedIn: 'root' })
export class ProductionLinesApi extends ErpResource<
  ProductionLineRow,
  ProductionLinePayload
> {
  static readonly PATH = 'production-lines';
  readonly path = ProductionLinesApi.PATH;
}

/** `apps/erp/src/modules/manufacturing/machines`. */
@Injectable({ providedIn: 'root' })
export class MachinesApi extends ErpResource<MachineRow, MachinePayload> {
  static readonly PATH = 'machines';
  readonly path = MachinesApi.PATH;

  enums(): Observable<MachineEnums> {
    return this.api.get<MachineEnums>(`${this.path}/enums`);
  }

  /**
   * The machines of one line, for a stage run's picker.
   *
   * Scoped through the LIST rather than the lookup because the lookup's filter is
   * static — and an unscoped machine picker on a stage run would offer the
   * pulper on line 2 to a batch running on line 1.
   */
  forLine(productionLineId: ObjectId): Observable<MachineRow[]> {
    return this.api
      .list<MachineRow>(this.path, {
        limit: 200,
        columns: { productionLineId, isActive: 'true' },
      } as any)
      .pipe(map((page) => page.items));
  }
}

/**
 * The configurable process — `apps/erp/src/modules/manufacturing/production-stages`.
 *
 * The one module in this area that is not really a catalogue: a stage declares
 * what it measures, and phase 4 stores values against that declaration.
 */
@Injectable({ providedIn: 'root' })
export class ProductionStagesApi extends ErpResource<
  ProductionStageRow,
  ProductionStagePayload
> {
  static readonly PATH = 'production-stages';
  readonly path = ProductionStagesApi.PATH;

  enums(): Observable<StageEnums> {
    return this.api.get<StageEnums>(`${this.path}/enums`);
  }

  /**
   * The process, in order.
   *
   * `lineId` narrows to that line's stages **plus the ones that belong to every
   * line** — most stages are shared, so filtering to only the pinned ones would
   * render a process with holes in it.
   */
  process(lineId?: ObjectId): Observable<ProductionStageRow[]> {
    return this.api.query<ProductionStageRow[]>(`${this.path}/process`, {
      lineId: lineId ?? undefined,
    });
  }
}

/** `apps/erp/src/modules/manufacturing/waste-types`. */
@Injectable({ providedIn: 'root' })
export class WasteTypesApi extends ErpResource<WasteTypeRow, WasteTypePayload> {
  static readonly PATH = 'waste-types';
  readonly path = WasteTypesApi.PATH;

  enums(): Observable<WasteTypeEnums> {
    return this.api.get<WasteTypeEnums>(`${this.path}/enums`);
  }
}

/** `apps/erp/src/modules/manufacturing/quality-parameters`. */
@Injectable({ providedIn: 'root' })
export class QualityParametersApi extends ErpResource<
  QualityParameterRow,
  QualityParameterPayload
> {
  static readonly PATH = 'quality-parameters';
  readonly path = QualityParametersApi.PATH;

  enums(): Observable<QualityParameterEnums> {
    return this.api.get<QualityParameterEnums>(`${this.path}/enums`);
  }
}

/** `apps/erp/src/modules/manufacturing/cost-components`. */
@Injectable({ providedIn: 'root' })
export class CostComponentsApi extends ErpResource<
  CostComponentRow,
  CostComponentPayload
> {
  static readonly PATH = 'cost-components';
  readonly path = CostComponentsApi.PATH;

  enums(): Observable<CostComponentEnums> {
    return this.api.get<CostComponentEnums>(`${this.path}/enums`);
  }
}

/**
 * Recipes — `apps/erp/src/modules/manufacturing/recipes`.
 *
 * Versioned and dated, so a formula change never re-prices the past. The four
 * calls below are the whole lifecycle: a draft is edited, activated, superseded
 * by a new version, and eventually archived — and an active one is never edited.
 */
@Injectable({ providedIn: 'root' })
export class RecipesApi extends ErpResource<RecipeRow, RecipePayload> {
  static readonly PATH = 'recipes';
  readonly path = RecipesApi.PATH;

  enums(): Observable<RecipeEnums> {
    return this.api.get<RecipeEnums>(`${this.path}/enums`);
  }

  /**
   * The recipe in force for a product on a date.
   *
   * `on` is the reason recipes are versioned at all: a batch made in February
   * resolves February's formula, not the one revised in March. Returns `null`
   * when the product has none, which is a legitimate state rather than an error.
   */
  activeFor(productId: ObjectId, on?: string): Observable<RecipeRow | null> {
    return this.api.query<RecipeRow | null>(`${this.path}/active`, {
      productId,
      on: on ?? undefined,
    });
  }

  /**
   * Scales the recipe to a target output.
   *
   * Quantities are stated per `outputQuantity`, so 100 tonnes is a
   * multiplication — done server-side so there is one definition of scaling
   * rather than a copy in every screen that needs it.
   */
  plan(id: ObjectId, targetQuantity: number): Observable<RecipePlan> {
    return this.api.query<RecipePlan>(`${this.path}/${id}/plan`, {
      targetQuantity,
    });
  }

  /**
   * Puts the recipe into service.
   *
   * Omitting `effectiveTo` is a **succession** and closes the running recipe the
   * day before. Sending one is an **insertion**, and an overlap is refused
   * rather than resolved.
   */
  activate(
    id: ObjectId,
    payload: ActivateRecipePayload = {},
  ): Observable<RecipeRow> {
    return this.api.post<RecipeRow>(`${this.path}/${id}/activate`, payload);
  }

  /** Takes it out of service. Past orders keep resolving it. */
  archive(id: ObjectId): Observable<RecipeRow> {
    return this.api.post<RecipeRow>(`${this.path}/${id}/archive`, {});
  }

  /**
   * Copies an active recipe into a new draft version.
   *
   * The supported way to change a formula: the running one stays exactly as it
   * was for the batches already made against it.
   */
  newVersion(id: ObjectId): Observable<RecipeRow> {
    return this.api.post<RecipeRow>(`${this.path}/${id}/new-version`, {});
  }

  /** Every version of one product, newest first — what a history panel shows. */
  versionsOf(productId: ObjectId): Observable<{ items: RecipeRow[] }> {
    return this.api.list<RecipeRow>(this.path, {
      limit: 100,
      columns: { productId },
    } as any) as any;
  }

  override lookup(search?: string): Observable<LookupItem[]> {
    return this.api.lookup<LookupItem>(`${this.path}/lookup`, search);
  }
}
