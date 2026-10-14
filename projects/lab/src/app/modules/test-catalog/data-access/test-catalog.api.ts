import { Injectable } from '@angular/core';
import { Observable, map } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import { ParsedPrice, PriceTemplateRow } from '../price-lists/price-template';
import {
  LabParameterPayload,
  LabParameterRow,
  LabParameterUsage,
  PriceImportResult,
  PriceListItemPayload,
  PriceListPayload,
  PriceListRow,
  TestCategoryPayload,
  TestCategoryRow,
  TestDefinitionPayload,
  TestDefinitionRow,
  TestGroupPayload,
  TestGroupRow,
  TestParameter,
  TestParameterPayload,
  TestSection,
} from './test-catalog.models';

/** Test categories (API guide section 5.2). */
@Injectable({ providedIn: 'root' })
export class TestCategoriesApi extends LisResource<TestCategoryRow, TestCategoryPayload> {
  static readonly PATH = 'test-categories';
  readonly path = TestCategoriesApi.PATH;
}

/**
 * The laboratory's REUSABLE parameters (`/lab-parameters`).
 *
 * One definition per measurable thing. An analysis does not own its columns —
 * it points at these, so Haemoglobin's unit, decimals, pick-list and reference
 * intervals are edited in one place and every analysis that reports it follows.
 */
@Injectable({ providedIn: 'root' })
export class LabParametersApi extends LisResource<
  LabParameterRow,
  LabParameterPayload
> {
  static readonly PATH = 'lab-parameters';
  readonly path = LabParametersApi.PATH;

  /**
   * Which analyses measure it. Worth showing BEFORE an edit, not just before a
   * deletion: changing an interval here changes how every one of them flags.
   */
  usage(id: ObjectId): Observable<LabParameterUsage> {
    return this.api.get<LabParameterUsage>(`${this.path}/${id}/usage`);
  }

  /** Rows the catalogue migration left for somebody qualified to decide. */
  needingReview(): Observable<LabParameterRow[]> {
    return this.api.get<LabParameterRow[]>(`${this.path}/review`);
  }

  markReviewed(id: ObjectId): Observable<LabParameterRow> {
    return this.api.patch<LabParameterRow>(`${this.path}/${id}/reviewed`, {});
  }
}

/**
 * Test definitions and the parameters they measure (API guide section 5.3).
 *
 * A column is addressed by the LINK's own id at the collection root
 * (`/test-definitions/parameters/:parameterId`), not nested under the
 * definition — only the list, add and reorder calls go through the definition.
 */
@Injectable({ providedIn: 'root' })
export class TestDefinitionsApi extends LisResource<
  TestDefinitionRow,
  TestDefinitionPayload
> {
  static readonly PATH = 'test-definitions';
  readonly path = TestDefinitionsApi.PATH;

  /**
   * The columns of one analysis, each already composed with the reusable
   * definition behind it — name, unit, input type, options, intervals and
   * formula all arrive resolved. This is what drives the result-entry form.
   */
  parameters(id: ObjectId): Observable<TestParameter[]> {
    return this.api
      .get<{ parameters?: TestParameter[] } | TestParameter[]>(
        `${this.path}/${id}/parameters`,
      )
      .pipe(
        map((response) =>
          Array.isArray(response) ? response : (response?.parameters ?? []),
        ),
      );
  }

  /**
   * Links a parameter to an existing analysis — by id, or by code for one made
   * from the test (anything a create may carry in `parameters`).
   */
  addParameter(
    id: ObjectId,
    payload: NonNullable<TestDefinitionPayload['parameters']>[number],
  ): Observable<TestParameter> {
    return this.api.post<TestParameter>(`${this.path}/${id}/parameters`, payload);
  }

  /**
   * Edits how THIS analysis uses the parameter — order, required, visible,
   * label. A unit or an interval belongs to the parameter itself and is
   * changed through `LabParametersApi`, where it applies everywhere at once.
   */
  updateParameter(
    parameterId: ObjectId,
    payload: Partial<TestParameterPayload>,
  ): Observable<TestParameter> {
    return this.api.patch<TestParameter>(
      `${this.path}/parameters/${parameterId}`,
      payload,
    );
  }

  /**
   * Replaces an existing test's sections — sent whole, ids kept — and answers
   * with the test. A section left out ungroups its parameters server-side.
   */
  saveSections(id: ObjectId, sections: TestSection[]): Observable<TestDefinitionRow> {
    return this.api.patch<TestDefinitionRow>(`${this.path}/${id}`, { sections });
  }

  /** A whole drag-and-drop in one save, by link id. */
  reorderParameters(id: ObjectId, order: ObjectId[]): Observable<TestParameter[]> {
    return this.api.patch<TestParameter[]>(`${this.path}/${id}/parameters/order`, {
      order,
    });
  }

  /** Takes the column off this analysis. The parameter itself stays. */
  removeParameter(parameterId: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/parameters/${parameterId}`);
  }
}

/**
 * Price lists (API guide section 5.4). The default list is applied
 * automatically when a visit is created without one.
 */
@Injectable({ providedIn: 'root' })
export class PriceListsApi extends LisResource<PriceListRow, PriceListPayload> {
  static readonly PATH = 'price-lists';
  readonly path = PriceListsApi.PATH;

  setDefault(id: ObjectId): Observable<PriceListRow> {
    return this.api.patch<PriceListRow>(`${this.path}/${id}/set-default`, {});
  }

  /** Upsert one test's price on the list. */
  upsertItem(id: ObjectId, payload: PriceListItemPayload): Observable<PriceListRow> {
    return this.api.patch<PriceListRow>(`${this.path}/${id}/items`, payload);
  }

  removeItem(id: ObjectId, testId: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}/items/${testId}`);
  }

  /**
   * Every usable test with what this list charges for it — the rows the price
   * spreadsheet is written from. The whole catalogue in one answer, not a page
   * of twenty: a partial file would price a laboratory's catalogue partially.
   */
  priceTemplate(id: ObjectId): Observable<PriceTemplateRow[]> {
    return this.api.get<PriceTemplateRow[]>(`${this.path}/${id}/template`);
  }

  /**
   * The edited spreadsheet, as one write. Answers with what it did — updated,
   * added, unchanged, and the ids of rows whose test no longer exists — and
   * with the list itself, so the screen can show the new prices without asking
   * again.
   */
  importItems(id: ObjectId, items: ParsedPrice[]): Observable<PriceImportResult> {
    return this.api.patch<PriceImportResult>(`${this.path}/${id}/items/import`, { items });
  }
}

/**
 * Test groups (`/test-groups`) — the laboratory's own bundles of tests, which
 * the visit picker offers as one-click chips.
 */
@Injectable({ providedIn: 'root' })
export class TestGroupsApi extends LisResource<TestGroupRow, TestGroupPayload> {
  static readonly PATH = 'test-groups';
  readonly path = TestGroupsApi.PATH;
}

