import { HttpContext } from '@angular/common/http';
import { inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { FORM_SUBMIT } from '../http/form-submit.token';
import { ApiService } from './api.service';
import { LookupItem, ObjectId } from '../models/erp.models';

/**
 * The REST shape every ERP module repeats:
 *
 *   GET    /<path>              list        (page/limit/sort/search/filters)
 *   GET    /<path>/lookup       dropdown    (flat, already localized, max 50)
 *   GET    /<path>/deleted      soft-deleted rows  (needs `view_deleted`)
 *   GET    /<path>/:id          one record
 *   POST   /<path>              create
 *   PATCH  /<path>/:id          update
 *   DELETE /<path>/:id          soft delete
 *   PATCH  /<path>/:id/restore  restore
 *
 * A module client extends this and adds only what is unique to it (password
 * resets, and later goods receipts, work orders…). The ERP has no bulk
 * endpoints and no hard delete, so this base deliberately offers neither: one
 * id per call is the whole write surface, and nothing is ever destroyed
 * permanently.
 */
export abstract class ErpResource<TRow, TPayload = Partial<TRow>, TDetail = TRow> {
  protected readonly api = inject(ApiService);

  /** Collection path, without a leading slash (e.g. `users`). */
  abstract readonly path: string;

  list(query?: ListQuery): Observable<Paginated<TRow>> {
    return this.api.list<TRow>(this.path, query);
  }

  lookup(search?: string): Observable<LookupItem[]> {
    return this.api.lookup<LookupItem>(`${this.path}/lookup`, search);
  }

  /** Soft-deleted rows — needs `<module>:view_deleted`, else a 403. */
  deleted(query?: ListQuery): Observable<Paginated<TRow>> {
    return this.api.list<TRow>(`${this.path}/deleted`, query);
  }

  get(id: ObjectId): Observable<TDetail> {
    return this.api.get<TDetail>(`${this.path}/${id}`);
  }

  /**
   * These two are what a form submits, and the ONLY two: an action endpoint
   * (`/:id/post`, `/:id/reverse`, …) is declared by the module client. So this
   * is the whole of the form path, and marking it here is what lets the error
   * interceptor keep a 422 quiet for a form — which renders it on the offending
   * control — while a row action's 422 is toasted, having nowhere else to go.
   */
  private formContext(): HttpContext {
    return new HttpContext().set(FORM_SUBMIT, true);
  }

  create(payload: TPayload): Observable<TDetail> {
    return this.api.post<TDetail>(this.path, payload, this.formContext());
  }

  update(id: ObjectId, payload: Partial<TPayload>): Observable<TDetail> {
    return this.api.patch<TDetail>(`${this.path}/${id}`, payload, this.formContext());
  }

  /** Soft delete — the row leaves normal lists but can be restored. */
  remove(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}`);
  }

  restore(id: ObjectId): Observable<TDetail> {
    return this.api.patch<TDetail>(`${this.path}/${id}/restore`, {});
  }
}
