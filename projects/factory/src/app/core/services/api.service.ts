import { inject, Injectable } from '@angular/core';
import { HttpClient, HttpContext, HttpParams, HttpResponse } from '@angular/common/http';
import { map, Observable } from 'rxjs';
import { ListQuery, lisQueryParams, normalizeList, Paginated } from '@space/core-http';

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

/**
   * A GET whose response is NOT a paginated envelope but which still takes
   * query parameters — the stock reports, and the lot picker.
   *
   * `list()` renders a `ListQuery` (page/limit/sort/search) and `get()` takes
   * no params at all, so neither fits a flat query like
   * `?byWarehouse=true&asOf=2026-08-31`. Kept here rather than built with a
   * bare HttpClient in each module so there stays ONE place that knows the
   * base URL and how it is joined.
   *
   * `false` and `0` are kept while ```, null and undefined are dropped:
   * `byWarehouse=false` is a meaningful answer, an untouched control is not.
   */
  query<T>(
    path: string,
    params: Record<string, string | number | boolean | null | undefined> = {},
  ): Observable<T> {
    let httpParams = new HttpParams();
    for (const [key, value] of Object.entries(params)) {
      if (value === null || value === undefined || value === '') continue;
      httpParams = httpParams.set(key, String(value));
    }
    return this.http.get<T>(this.buildUrl(path), { params: httpParams });
  }

  /**
   * `context` carries the per-request markers the interceptors read — today
   * only `FORM_SUBMIT`, which decides whether a 422 is toasted or left for a
   * form to render against its own fields.
   */
  post<T>(path: string, body?: unknown, context?: HttpContext): Observable<T> {
    return this.http.post<T>(this.buildUrl(path), body ?? {}, { context });
  }

  /**
   * A blob endpoint — the only one so far is an employee document's file.
   *
   * `observe: 'response'` because the filename comes back on
   * `Content-Disposition`, not in the body. The ERP serves these as
   * `attachment` and never `inline`: they are staff-uploaded scans, and
   * rendering one in the app's own origin is how a stored-XSS lands.
   */
  download(path: string): Observable<HttpResponse<Blob>> {
    return this.http.get(this.buildUrl(path), { responseType: 'blob', observe: 'response' });
  }

  /**
   * A blob from a POST — an action whose RESULT is the file.
   *
   * The weighbridge camera is the case: asking for a picture makes the device
   * take one, which is a POST, and the picture itself is the only useful answer.
   * Splitting it into "take one" and "now fetch the one you took" would be two
   * round trips for somebody standing at a barrier watching a lorry.
   *
   * `observe: 'response'` for the same reason `download` uses it — the headers
   * carry the content type, and a caller object-URLing the body needs it.
   */
  downloadPost(path: string, body?: unknown): Observable<HttpResponse<Blob>> {
    return this.http.post(this.buildUrl(path), body ?? {}, {
      responseType: 'blob',
      observe: 'response',
    });
  }

  patch<T>(path: string, body?: unknown, context?: HttpContext): Observable<T> {
    return this.http.patch<T>(this.buildUrl(path), body ?? {}, { context });
  }

  delete<T>(path: string, body?: unknown): Observable<T> {
    return this.http.delete<T>(this.buildUrl(path), { body });
  }
}
