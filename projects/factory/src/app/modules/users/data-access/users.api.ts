import { HttpResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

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
   * Sets a user's photo (`POST /users/:id/profile-image`, 200) and returns the
   * updated user.
   *
   * It REPLACES: a person has one face, so there is no list to append to, and
   * the previous file is deleted server-side once the record points at the new
   * one. Needs `erp_users:update` — the same permission as any other edit of
   * the record, deliberately not a code of its own.
   *
   * Sent as `multipart/form-data` under the field name `file`. The
   * `Content-Type` is left to the browser: setting it by hand omits the
   * multipart boundary, and the server then reads no file at all.
   */
  uploadProfileImage(id: ObjectId, file: File): Observable<ErpUserRow> {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<ErpUserRow>(`${this.path}/${id}/profile-image`, body);
  }

  /**
   * One user's photo as a BLOB (`GET /users/:id/profile-image`).
   *
   * Never an `img` src: the endpoint is authenticated, so a bare URL in a tag
   * would arrive without the bearer token — and it is served as an attachment
   * rather than inline, because rendering uploaded bytes in the app's own
   * origin is how a stored-XSS lands. Fetch it, `URL.createObjectURL` it, and
   * revoke that url on destroy.
   *
   * `4xx` when the user has no photo, which is the ordinary case. Read
   * `profileImage` off the row first rather than probing this.
   */
  downloadProfileImage(id: ObjectId): Observable<HttpResponse<Blob>> {
    return this.api.download(`${this.path}/${id}/profile-image`);
  }

  /** Removes the photo, keeping the login (`DELETE`, returns the user). */
  deleteProfileImage(id: ObjectId): Observable<ErpUserRow> {
    return this.api.delete<ErpUserRow>(`${this.path}/${id}/profile-image`);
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
