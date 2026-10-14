import { inject, Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ApiService } from './api.service';
import { AuditLogRow, ObjectId } from '../models/erp.models';

/** What the trail can be filtered by, per the server. */
export interface AuditFilters {
  /** The modules the trail actually holds — not every module that exists. */
  modules: string[];
  /** Every action the enum defines, so a filter cannot offer one that never matches. */
  actions: string[];
}

/**
 * `apps/erp/src/modules/audit-logs`.
 *
 * A core service rather than a feature one: the trail spans every module, and an
 * entity history belongs on an employee, a leave request and a payroll period
 * alike.
 *
 * READ-ONLY, so this does not extend `ErpResource` — there is no create, update,
 * delete or restore to inherit, and inheriting them would advertise a write
 * surface the server does not have.
 */
@Injectable({ providedIn: 'root' })
export class AuditLogsApi {
  private readonly api = inject(ApiService);
  private readonly path = 'audit-logs';

  /**
   * The whole trail, newest first.
   *
   * Note the endpoint takes `page` / `limit` directly rather than through the
   * shared list-query pipe — audit rows are not a CRUD entity and have no
   * soft-delete or sort options — but `lisQueryParams` already renders both as
   * plain params, so the ordinary query works unchanged.
   */
  list(query?: ListQuery): Observable<Paginated<AuditLogRow>> {
    return this.api.list<AuditLogRow>(this.path, query);
  }

  /**
   * The filter lists, from the server.
   *
   * Asked for rather than hardcoded because a hand-kept copy drifts: the screen
   * used to offer four actions against an enum of sixteen, so filtering for a
   * deletion — stored as `soft_delete` — matched nothing and read as an empty
   * trail rather than as a wrong filter.
   */
  filters(): Observable<AuditFilters> {
    return this.api.get<AuditFilters>(`${this.path}/filters`);
  }

  /**
   * Everything that ever happened to one record, newest first — the "history"
   * tab on an employee, a leave request or a payroll period.
   */
  forEntity(entityId: ObjectId): Observable<AuditLogRow[]> {
    return this.api.get<AuditLogRow[]>(`${this.path}/entity/${entityId}`);
  }
}
