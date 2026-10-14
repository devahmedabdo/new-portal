import { inject, Injectable } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { ListQuery, lisQueryParams, normalizeList, Paginated } from '@space/core-http';

import { environment } from '../../../environments/environment';

/**
 * The Space ADMIN transport.
 *
 * One origin serves the whole portal — an admin principal is global, so unlike
 * the tenant dashboard there is no service code to resolve and no per-tenant
 * base URL to build.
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
   * owns; `lisQueryParams` renders it in the dialect the admin API's
   * `ParseQueryPipe` reads (`?page=&limit=&search=&sort=-createdAt&status[in]=…`).
   */
  list<Item>(path: string, query?: ListQuery, itemsKey = 'data'): Observable<Paginated<Item>> {
    return this.http
      .get<unknown>(this.buildUrl(path), { params: lisQueryParams(query) })
      .pipe(map((raw) => normalizeList<Item>(raw, itemsKey)));
  }

  /**
   * A `/lookup` endpoint: a flat, already-localized array capped server-side —
   * no pagination envelope, so it bypasses `normalizeList`.
   */
  lookup<Item>(path: string, search?: string): Observable<Item[]> {
    const params = search ? lisQueryParams({ search }) : undefined;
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
