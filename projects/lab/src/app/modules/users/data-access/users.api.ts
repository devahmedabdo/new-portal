import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { BulkJobAccepted, ObjectId } from '../../../core/models/lis.models';
import { RolePayload, RoleRow, UserPayload, UserRow } from './users.models';

/**
 * Bulk endpoints shared by users and roles (API guide sections 7.1 / 7.2).
 *
 * `POST /bulk` is QUEUED (202 Accepted) and returns a job id; the other bulk
 * verbs apply immediately. `PUT /bulk` applies ONE patch to many records.
 */
abstract class BulkResource<TRow, TPayload> extends LisResource<TRow, TPayload> {
  /** Queued import — the response identifies the job, the rows are not there yet. */
  createMany(payloads: TPayload[]): Observable<BulkJobAccepted> {
    return this.api.post<BulkJobAccepted>(`${this.path}/bulk`, payloads);
  }

  /** Apply one patch to many records (e.g. move users to another role). */
  updateMany(ids: ObjectId[], data: Partial<TPayload>): Observable<unknown> {
    return this.api.put(`${this.path}/bulk`, { ids, data });
  }

  removeMany(ids: ObjectId[]): Observable<unknown> {
    return this.api.delete(`${this.path}/bulk`, { ids });
  }

  hardDeleteMany(ids: ObjectId[]): Observable<unknown> {
    return this.api.delete(`${this.path}/bulk/hard`, { ids });
  }

  restoreMany(ids: ObjectId[]): Observable<unknown> {
    return this.api.patch(`${this.path}/bulk/restore`, { ids });
  }
}

/** Users (API guide section 7.1). */
@Injectable({ providedIn: 'root' })
export class UsersApi extends BulkResource<UserRow, UserPayload> {
  static readonly PATH = 'users';
  readonly path = UsersApi.PATH;

  /**
   * Replace which branches a user is scoped to (API guide section 7.4). `[]`
   * clears the assignment and makes them tenant-wide.
   *
   * Its own endpoint on purpose: `PATCH /users/:id` strips `branchIds`, so
   * changing who can see what never rides along on an ordinary profile edit.
   * Every id is validated to be an active branch of this tenant — an unknown one
   * is a 422.
   */
  setBranches(id: ObjectId, branchIds: ObjectId[]): Observable<UserRow> {
    return this.api.patch<UserRow>(`${this.path}/${id}/branches`, { branchIds });
  }
}

/** Roles (API guide section 7.2) — the same surface as users, minus export. */
@Injectable({ providedIn: 'root' })
export class RolesApi extends BulkResource<RoleRow, RolePayload> {
  static readonly PATH = 'roles';
  readonly path = RolesApi.PATH;
}
