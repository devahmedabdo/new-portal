import { inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ApiService } from './api.service';
import { LookupItem, ObjectId } from '../models/admin.models';

/**
 * The REST shape every admin-API module repeats:
 *
 *   GET    /<path>              list        (page/limit/sort/search/filters)
 *   GET    /<path>/lookup       dropdown    (flat, already localized)
 *   GET    /<path>/deleted      soft-deleted rows  (needs `view_deleted`)
 *   GET    /<path>/:id          one record
 *   POST   /<path>              create
 *   PATCH  /<path>/:id          update
 *   DELETE /<path>/:id          soft delete
 *   PATCH  /<path>/:id/restore  restore
 *
 * A module client extends this and adds only what is unique to it (tenant
 * provisioning, password resets…). There are no bulk endpoints and no export
 * endpoints on the admin API, so this base deliberately offers neither — one id
 * per call is the whole write surface.
 */
export abstract class AdminResource<TRow, TPayload = Partial<TRow>, TDetail = TRow> {
  protected readonly api = inject(ApiService);

  /** Collection path, without a leading slash (e.g. `tenants`). */
  abstract readonly path: string;

  list(query?: ListQuery): Observable<Paginated<TRow>> {
    return this.api.list<TRow>(this.path, query);
  }

  lookup(search?: string): Observable<LookupItem[]> {
    return this.api.lookup<LookupItem>(`${this.path}/lookup`, search);
  }

  /** Soft-deleted rows — needs `<module>:view_deleted`. */
  deleted(query?: ListQuery): Observable<Paginated<TRow>> {
    return this.api.list<TRow>(`${this.path}/deleted`, query);
  }

  get(id: ObjectId): Observable<TDetail> {
    return this.api.get<TDetail>(`${this.path}/${id}`);
  }

  create(payload: TPayload): Observable<TDetail> {
    return this.api.post<TDetail>(this.path, payload);
  }

  update(id: ObjectId, payload: Partial<TPayload>): Observable<TDetail> {
    return this.api.patch<TDetail>(`${this.path}/${id}`, payload);
  }

  /** Soft delete — the row leaves normal lists but can be restored. */
  remove(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}`);
  }

  /**
   * Permanent delete — needs `<module>:hard_delete`, a grant of its own.
   * Offered from the restore queue: it is the only way a row ever leaves the
   * database, and the only way the code it holds is freed.
   */
  hardDelete(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}/hard`);
  }

  restore(id: ObjectId): Observable<TDetail> {
    return this.api.patch<TDetail>(`${this.path}/${id}/restore`, {});
  }
}
