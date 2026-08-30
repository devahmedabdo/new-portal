import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { ListQuery, lisQueryParams, normalizeList, Paginated } from '@space-core-http';

import { environment } from '../../../environments/environment';

/**
 * The Space ERP transport.
 *
 * One origin serves the whole app. The ERP is installed once, on site, for one
 * factory — there is no tenant to resolve, so unlike the lab dashboard there is
 * no service code in the credentials and no per-tenant base URL to build.
 *
 * Success responses are NOT wrapped: a list endpoint returns
 * `{ data, pagination }` and a single-record endpoint returns the record
 * itself. Errors ARE wrapped — `error.interceptor.ts` unwraps them into typed
 * `ApiError`s before they reach callers.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  readonly baseUrl: string = environment.apiUrl.replace(/\/+$/, '');

  private buildUrl(path: string): string {
    return `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
  }

  get<T>(path: string): Observable<T> {
    return this.http.get<T>(this.buildUrl(path));
  }

  /**
   * A paginated list. `query` is the canonical `ListQuery` the data-table store
   * owns; `lisQueryParams` renders it in the dialect the ERP's `ParseQueryPipe`
   * reads (`?page=&limit=&search=&sort=-createdAt&status=…`).
   *
   * The rows live under `data`, and `pagination` is the ERP's
   * `{ total, page, limit, pages }` flavour, which `normalizeList` recognizes.
   */
  list<Item>(path: string, query?: ListQuery, itemsKey = 'data'): Observable<Paginated<Item>> {
    return this.http
      .get<unknown>(this.buildUrl(path), { params: lisQueryParams(query) })
      .pipe(map((raw) => normalizeList<Item>(raw, itemsKey)));
  }

  /**
   * A `/lookup` endpoint: a flat, already-localized array capped server-side at
   * 50 rows — no pagination envelope, so it bypasses `normalizeList`.
   *
   * `filters` carries the scoping some lookups need — `?departmentId=` on
   * sections and positions, for instance. Those are applied inside the query
   * rather than to the result, so they are not skewed by the 50-row cap, and
   * passing one is what keeps a picker from offering choices the save would
   * reject.
   */
  lookup<Item>(
    path: string,
    search?: string,
    filters?: Record<string, string | number | boolean | null | undefined>,
  ): Observable<Item[]> {
    let params = lisQueryParams(search ? { search } : {});
    for (const [key, value] of Object.entries(filters ?? {})) {
      if (value !== null && value !== undefined && value !== '') {
        params = params.set(key, String(value));
      }
    }
    return this.http.get<Item[]>(this.buildUrl(path), { params });
  }

  post<T>(path: string, body?: unknown): Observable<T> {
    return this.http.post<T>(this.buildUrl(path), body ?? {});
  }

  patch<T>(path: string, body?: unknown): Observable<T> {
    return this.http.patch<T>(this.buildUrl(path), body ?? {});
  }

  delete<T>(path: string, body?: unknown): Observable<T> {
    return this.http.delete<T>(this.buildUrl(path), { body });
  }
}
