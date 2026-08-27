import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { ListQuery, Paginated, normalizeList } from '@space-core-http';
import { Observable, map } from 'rxjs';

import { environment } from '../../../environments/environment';

/**
 * The HelpDesk transport (`portal.retm.sa/api`).
 *
 * Two things to know about this API:
 *
 * - **Lists take `?page=n` and nothing else.** There is no `limit`, no `sort`
 *   and no general `search`; page size is fixed server-side and sorting was
 *   done client-side in the legacy app. `hdQueryParams` therefore DROPS the
 *   rest of `ListQuery` rather than sending params the server ignores — see
 *   the note there before adding any.
 * - **Success responses are not wrapped.** A list returns
 *   `{ items, pagination: { current, per, total } }` and a single record
 *   returns the record. Errors *are* shaped (Laravel), and
 *   `error.interceptor.ts` turns them into typed `ApiError`s first.
 *
 * `normalizeList` already understands this envelope, so lists drop straight
 * into `provideDataTable({ fetch })`.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);

  readonly baseUrl: string = environment.apiUrl.replace(/\/+$/, '');

  private buildUrl(path: string): string {
    return `${this.baseUrl}/${path.replace(/^\/+/, '')}`;
  }

  get<T>(path: string, params?: HttpParams): Observable<T> {
    return this.http.get<T>(this.buildUrl(path), { params });
  }

  /**
   * A paginated list. Pass the canonical `ListQuery` the data-table store owns;
   * only the parts this API actually reads reach the wire.
   */
  list<Item>(path: string, query?: ListQuery, itemsKey = 'items'): Observable<Paginated<Item>> {
    return this.http
      .get<unknown>(this.buildUrl(path), { params: hdQueryParams(query) })
      .pipe(map((raw) => normalizeList<Item>(raw, itemsKey)));
  }

  /**
   * A `select/*` endpoint: a flat array, already localized, no envelope. Used
   * for dropdown sources, so it is what `provideCache` fetches through.
   */
  lookup<Item>(path: string): Observable<Item[]> {
    return this.http.get<Item[]>(this.buildUrl(path));
  }

  post<T>(path: string, body?: unknown): Observable<T> {
    return this.http.post<T>(this.buildUrl(path), body ?? {});
  }

  put<T>(path: string, body?: unknown): Observable<T> {
    return this.http.put<T>(this.buildUrl(path), body ?? {});
  }

  patch<T>(path: string, body?: unknown): Observable<T> {
    return this.http.patch<T>(this.buildUrl(path), body ?? {});
  }

  delete<T>(path: string, body?: unknown): Observable<T> {
    return this.http.delete<T>(this.buildUrl(path), { body });
  }
}

/**
 * `ListQuery` → the HelpDesk wire dialect.
 *
 * Deliberately narrow. The legacy client sent `?page=n` and, on exactly one
 * endpoint (`customer-success/search`), `?key=term`; `environment.paginationLimit`
 * existed but was referenced by zero files. Until an endpoint is confirmed to
 * honour `limit`/`sort`, sending them would only make the request look richer
 * than it is.
 */
export function hdQueryParams(query: ListQuery = {}): HttpParams {
  let params = new HttpParams();

  if (query.page && query.page > 1) {
    params = params.set('page', String(query.page));
  }

  // The API's one search parameter is `key`, not `search`.
  const search = typeof query.search === 'string' ? query.search.trim() : '';
  if (search) params = params.set('key', search);

  return params;
}
