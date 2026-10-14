import { inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';
import { ApiService } from './api.service';
import { LookupItem, ObjectId } from '../models/lis.models';

/**
 * The REST shape every Space LIS module repeats:
 *
 *   GET    /<path>              list        (page/limit/sort/search/filters)
 *   GET    /<path>/lookup       dropdown    (flat, localized, max 50)
 *   GET    /<path>/deleted      soft-deleted rows
 *   GET    /<path>/:id          one record
 *   POST   /<path>              create
 *   PATCH  /<path>/:id          update
 *   DELETE /<path>/:id          soft delete
 *   DELETE /<path>/:id/hard     permanent delete
 *   PATCH  /<path>/:id/restore  restore
 *   POST   /<path>/export       queue an Excel export of the current query
 *
 * A module client extends this and adds only what is unique to it (visit
 * items, result verification, invoice discounts…). Endpoints a module does
 * not expose are simply never called — the base does not assume they exist.
 */
export abstract class LisResource<TRow, TPayload = Partial<TRow>, TDetail = TRow> {
  protected readonly api = inject(ApiService);

  /** Collection path, without a leading slash (e.g. `patients`). */
  abstract readonly path: string;

  list(query?: ListQuery): Observable<Paginated<TRow>> {
    return this.api.list<TRow>(this.path, query);
  }

  /**
   * Dropdown source: a flat array with `_id` + a pre-localized `label`, plus
   * module-specific metadata at the top level. No pagination, capped at 50.
   */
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

  /** Soft delete — the row disappears from normal lists but can be restored. */
  remove(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}`);
  }

  /** Permanent delete — needs `<module>:hard_delete`. */
  hardDelete(id: ObjectId): Observable<unknown> {
    return this.api.delete(`${this.path}/${id}/hard`);
  }

  restore(id: ObjectId): Observable<TDetail> {
    return this.api.patch<TDetail>(`${this.path}/${id}/restore`, {});
  }
}
