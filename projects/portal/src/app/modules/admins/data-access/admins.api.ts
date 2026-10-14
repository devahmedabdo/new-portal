import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { AdminResource } from '../../../core/services/admin-resource';
import { ObjectId } from '../../../core/models/admin.models';
import { PermissionGroup } from '../../../core/permissions/perm-catalog';
import {
  AdminRolePayload,
  AdminRoleRow,
  AdminUserPayload,
  AdminUserRow,
} from './admins.models';

/** `apps/admin/src/modules/admin-users`. */
@Injectable({ providedIn: 'root' })
export class AdminsApi extends AdminResource<AdminUserRow, AdminUserPayload> {
  static readonly PATH = 'admins';
  readonly path = AdminsApi.PATH;

  /**
   * Passwords do not travel through the generic update path — the server strips
   * them there, because writing one that way would skip both hashing and session
   * invalidation. This is the only endpoint that sets one.
   */
  setPassword(id: ObjectId, newPassword: string): Observable<unknown> {
    return this.api.patch(`${this.path}/${id}/password`, { newPassword });
  }
}

/** `apps/admin/src/modules/admin-roles`. */
@Injectable({ providedIn: 'root' })
export class AdminRolesApi extends AdminResource<AdminRoleRow, AdminRolePayload> {
  static readonly PATH = 'admin-roles';
  readonly path = AdminRolesApi.PATH;

  /**
   * The authoritative grouped catalogue the permission picker renders. Fetched
   * rather than mirrored in the frontend: the server owns `ADMIN_PERMISSIONS` and
   * enum-checks every saved code against it, so a stale local copy would show
   * checkboxes that fail the save.
   */
  permissionCatalogue(): Observable<PermissionGroup[]> {
    return this.api.get<PermissionGroup[]>(`${this.path}/permissions`);
  }
}
