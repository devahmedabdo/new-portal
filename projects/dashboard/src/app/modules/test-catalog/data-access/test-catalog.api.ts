import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  PriceListItemPayload,
  PriceListPayload,
  PriceListRow,
  TestCategoryPayload,
  TestCategoryRow,
  TestDefinitionPayload,
  TestDefinitionRow,
  TestParameter,
  TestParameterPayload,
} from './test-catalog.models';

/** Test categories (API guide section 5.2). */
@Injectable({ providedIn: 'root' })
export class TestCategoriesApi extends LisResource<TestCategoryRow, TestCategoryPayload> {
  static readonly PATH = 'test-categories';
  readonly path = TestCategoriesApi.PATH;
}

/**
 * Test definitions and their parameters (API guide section 5.3).
 *
 * Parameters are addressed by their OWN id at the collection root
 * (`/test-definitions/parameters/:parameterId`), not nested under the
 * definition — only the create and list calls go through the definition.
 */
@Injectable({ providedIn: 'root' })
export class TestDefinitionsApi extends LisResource<
  TestDefinitionRow,
  TestDefinitionPayload
> {
  static readonly PATH = 'test-definitions';
  readonly path = TestDefinitionsApi.PATH;

  /** The measurements inside one test — drives the result-entry form. */
  parameters(id: ObjectId): Observable<TestParameter[]> {
    return this.api.get<TestParameter[]>(`${this.path}/${id}/parameters`);
  }

  addParameter(id: ObjectId, payload: TestParameterPayload): Observable<TestParameter> {
    return this.api.post<TestParameter>(`${this.path}/${id}/parameters`, payload);
  }

  updateParameter(
    parameterId: ObjectId,
    payload: Partial<TestParameterPayload>,
  ): Observable<TestParameter> {
    return this.api.patch<TestParameter>(
      `${this.path}/parameters/${parameterId}`,
      payload,
    );
  }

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
}
