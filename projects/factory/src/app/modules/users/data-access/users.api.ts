import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space-core-http';

import { ErpResource } from '../../../core/services/erp-resource';
import { ObjectId } from '../../../core/models/erp.models';
import { PermissionGroup } from '../../../core/permissions/perm-catalog';
import {
  ErpRolePayload,
  ErpRoleRow,
  ErpUserPayload,
  ErpUserRow,
  UserLookup,
} from './users.models';

/** `apps/erp/src/modules/users`. */
@Injectable({ providedIn: 'root' })
export class UsersApi extends ErpResource<ErpUserRow, ErpUserPayload> {
  static readonly PATH = 'users';
  readonly path = UsersApi.PATH;

  /**
   * The typed lookup. `employeeId` rides along on every row so the employee
   * form can disable the logins that are already taken rather than offering one
   * and getting a 422 back.
   */
  override lookup(search?: string): Observable<UserLookup[]> {
    return this.api.lookup<UserLookup>(`${this.path}/lookup`, search);
  }

  /**
   * An administrator resetting SOMEBODY ELSE's password
   * (`PATCH /users/:id/password`, 204).
   *
   * Passwords do not travel through the generic update path — the server strips
   * them there, because writing one that way would skip both hashing and
   * session invalidation. This is the only endpoint that sets another user's.
   * A user changing their own goes through `PATCH /auth/change-password`, which
   * demands the old password and revokes their sessions.
   */
  setPassword(id: ObjectId, newPassword: string): Observable<unknown> {
    return this.api.patch(`${this.path}/${id}/password`, { newPassword });
  }

  /**
   * Everyone holding one role. Call it BEFORE offering to delete that role: the
   * server refuses the delete while anyone still holds it, and showing who is
   * affected is far more useful than relaying `Cannot delete resource because
   * dependent records exist`.
   */
  byRole(roleId: ObjectId, query?: ListQuery): Observable<Paginated<ErpUserRow>> {
    return this.list({ ...query, columns: { ...query?.columns, roleId } });
  }
}

/** `apps/erp/src/modules/roles`. */
@Injectable({ providedIn: 'root' })
export class RolesApi extends ErpResource<ErpRoleRow, ErpRolePayload> {
  static readonly PATH = 'roles';
  readonly path = RolesApi.PATH;

  private readonly users = inject(UsersApi);

  /**
   * The authoritative grouped catalogue the permission picker renders. Fetched
   * rather than mirrored in the frontend: the server owns `ERP_PERMISSIONS` and
   * enum-checks every saved code against it, so a stale local copy would show
   * checkboxes that fail the save — and would hide the codes each new ERP
   * module (inventory, purchasing, production…) adds on the server.
   */
  permissionCatalogue(): Observable<PermissionGroup[]> {
    return this.api.get<PermissionGroup[]>(`${this.path}/permissions`);
  }

  /**
   * How many users hold this role — the number the delete guard turns on.
   * One row is fetched because only the total is wanted; the row is discarded.
   */
  holderCount(roleId: ObjectId): Observable<number> {
    return this.users.byRole(roleId, { limit: 1 }).pipe(
      map((page) =>
        page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
      ),
    );
  }
}
