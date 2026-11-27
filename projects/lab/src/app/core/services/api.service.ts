import { inject, Injectable, Injector } from '@angular/core';
import { HttpClient, HttpResponse } from '@angular/common/http';
import { map, Observable, tap } from 'rxjs';
import { environment } from '../../../environments/environment';
import { ExportEnvelope, ExportFormat } from '@space/core-export';
import {
  ListQuery,
  lisQueryParams,
  normalizeList,
  Paginated,
} from '@space/core-http';

/**
 * The Space LIS transport. One origin serves every tenant (the tenant is
 * resolved from the `serviceCode` sent at login), so there is no per-tenant
 * base URL to build.
 *
 * Success responses are NOT wrapped: a list endpoint returns
 * `{ data, pagination }` and a single-record endpoint returns the record
 * itself. Errors ARE wrapped — `error.interceptor.ts` unwraps them into typed
 * `ApiError`s before they reach callers.
 */

/**
 * Result of queueing an export. The LIS builds workbooks in a background
 * worker, so an export is always a job id — never an inline file.
 */
export type ExportResult =
  | { kind: 'queued'; message: string; jobId: string }
  /** Kept for the shared toolbar contract; the LIS never returns inline files. */
  | { kind: 'file'; envelope: ExportEnvelope };

@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly injector = inject(Injector);

  readonly baseUrl: string = environment.apiUrl.replace(/\/+$/, '');

  private buildUrl(path: string, mainUrl?: string): string {
    const cleanPath = path.replace(/^\/+/, '');
    const base = (mainUrl ?? this.baseUrl).replace(/\/+$/, '');
    return `${base}/${cleanPath}`;
  }

  /**
   * Raw bytes, for a file the API serves behind the token.
   *
   * A picture attached to a result cannot be an `<img src>` pointing here: the
   * browser issues that request WITHOUT the Authorization header, so it comes
   * back 401 and renders as a broken image. The bytes are fetched like any
   * other call and handed to the page as an object URL.
   */
  blob(path: string, mainUrl?: string): Observable<Blob> {
    return this.http.get(this.buildUrl(path, mainUrl), { responseType: 'blob' });
  }

  get<T>(path: string, mainUrl?: string): Observable<T>;
  get<T>(path: string, mainUrl: string, fullResponse: true): Observable<HttpResponse<T>>;
  get<T>(
    path: string,
    mainUrl?: string,
    fullResponse = false,
  ): Observable<T> | Observable<HttpResponse<T>> {
    const url = this.buildUrl(path, mainUrl);
    return fullResponse
      ? this.http.get<T>(url, { observe: 'response' })
      : this.http.get<T>(url);
  }

  /**
   * A paginated list. `query` is the canonical `ListQuery` the data-table
   * store owns; `lisQueryParams` renders it in the LIS dialect
   * (`?page=&limit=&sort=-createdAt&status[in]=a,b&createdAt[gte]=…`).
   */
  list<Item>(
    path: string,
    query?: ListQuery,
    itemsKey = 'data',
    mainUrl?: string,
  ): Observable<Paginated<Item>> {
    return this.http
      .get<unknown>(this.buildUrl(path, mainUrl), { params: lisQueryParams(query) })
      .pipe(map((raw) => normalizeList<Item>(raw, itemsKey)));
  }

  /**
   * A `/lookup` endpoint: a flat, already-localized array capped at 50 items —
   * no pagination envelope, so it bypasses `normalizeList`.
   */
  lookup<Item>(path: string, search?: string, mainUrl?: string): Observable<Item[]> {
    const params = search ? lisQueryParams({ search }) : undefined;
    return this.http.get<Item[]>(this.buildUrl(path, mainUrl), { params });
  }

  post<T>(path: string, body?: unknown, mainUrl?: string): Observable<T> {
    return this.http.post<T>(this.buildUrl(path, mainUrl), body ?? {});
  }

  put<T>(path: string, body?: unknown, mainUrl?: string): Observable<T> {
    return this.http.put<T>(this.buildUrl(path, mainUrl), body ?? {});
  }

  patch<T>(path: string, body?: unknown, mainUrl?: string): Observable<T> {
    return this.http.patch<T>(this.buildUrl(path, mainUrl), body ?? {});
  }

  delete<T>(path: string, body?: unknown, mainUrl?: string): Observable<T> {
    return this.http.delete<T>(this.buildUrl(path, mainUrl), { body });
  }

  /** A blob endpoint (export downloads). */
  download(path: string, mainUrl?: string): Observable<HttpResponse<Blob>> {
    return this.http.get(this.buildUrl(path, mainUrl), {
      responseType: 'blob',
      observe: 'response',
    });
  }

  /**
   * What an export here produces: the worker's `.xlsx`, whatever is picked —
   * so the toolbar offers Excel alone, as one button. It offered CSV, PDF and
   * Print too, and each of them downloaded the same workbook.
   */
  readonly exportFormats: readonly ExportFormat[] = ['xlsx'];

  /**
   * Queue an export (API guide section 8). The export honours the same query
   * string as the list, so "export what I'm looking at" is the current query
   * verbatim. The returned job is handed to `ExportsService`, which polls it
   * and downloads the workbook when the worker finishes.
   *
   * Signature matches the shared export toolbar item in `@space/ui-entity`;
   * `title`/`filters` are unused by the LIS (the worker writes its own
   * "Filters Used" sheet from the query) but kept for that contract.
   */
  export(
    path: string,
    query: ListQuery,
    _title: string,
    _filters: Record<string, string>,
  ): Observable<ExportResult> {
    return this.http
      .post<{ jobId: string }>(this.buildUrl(`${path}/export`), {}, {
        params: lisQueryParams(query),
        // Excel has no time zones: the worker writes each date as THIS clock reads it.
        // Without it a visit at 22:39 in Cairo came out 20:39, and after midnight, the day before.
        headers: { 'x-time-zone': Intl.DateTimeFormat().resolvedOptions().timeZone },
      })
      .pipe(
        tap(({ jobId }) => this.trackExport(jobId)),
        map(({ jobId }) => ({ kind: 'queued', message: '', jobId }) as ExportResult),
      );
  }

  /**
   * Hand the queued job to `ExportsService`. Resolved lazily through the
   * injector because that service injects this one.
   */
  private trackExport(jobId: string): void {
    if (!jobId) return;
    // Deferred import avoids a module cycle (ExportsService -> ApiService).
    // Quietly: the toolbar has just said "in progress" itself.
    void import('../exports/exports.service').then(({ ExportsService }) =>
      this.injector.get(ExportsService).track(jobId, { announce: false }),
    );
  }
}
