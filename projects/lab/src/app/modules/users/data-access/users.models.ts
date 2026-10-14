import { EntityMeta, LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/lis.models';

/**
 * Users and roles (API guide sections 7.1 and 7.2).
 *
 * Passwords are never returned by any endpoint, and records with
 * `isSystem: true` cannot be edited or deleted.
 */

export interface RoleRef {
  _id: ObjectId;
  name: LocalizedText;
}

export interface UserRow extends SoftDeletable {
  username: string;
  name: LocalizedText;
  roleId: ObjectId | RoleRef | null;
  /**
   * The branches this user is pinned to. Empty (or absent) means TENANT-WIDE:
   * they see every branch. A pinned user sees their branches plus tenant-wide
   * records, never another branch's.
   *
   * Note the spelling: the record and the write payloads use `branchIds`, while
   * the login response spells the same thing `branchesIds` on `user`.
   */
  branchIds?: ObjectId[];
  lastLoginAt?: string | null;
}

export interface UserPayload {
  /** Minimum 3 characters. */
  username: string;
  /** Minimum 6 characters. Required on create; omit on update to keep it. */
  password?: string;
  name: LocalizedText;
  roleId: ObjectId;
  /**
   * Accepted on CREATE only. `PATCH /users/:id` strips it as a protected field —
   * letting a generic edit widen a user's own branch scope is exactly what the
   * isolation layer exists to prevent — so changes go through
   * `UsersApi.setBranches()`.
   */
  branchIds?: ObjectId[];
}

/** `PATCH /users/:id/branches` — replaces the assignment; `[]` clears it. */
export interface SetBranchesPayload {
  branchIds: ObjectId[];
}

export interface RoleRow extends SoftDeletable {
  name: LocalizedText;
  /** Validated against the permission catalogue — an unknown code is a 422. */
  permissions: string[];
}

export interface RolePayload {
  name: LocalizedText;
  permissions: string[];
}

/** The role id, whether the row embeds the record or just the id. */
export function userRoleId(user: UserRow | null): ObjectId | null {
  const value = user?.roleId;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The embedded role, when the list populated it. */
export function userRole(user: UserRow | null): RoleRef | null {
  const value = user?.roleId;
  return value && typeof value !== 'string' ? value : null;
}

/** System records are locked server-side; the UI renders them read-only. */
export function isLocked(row: EntityMeta | null | undefined): boolean {
  return !!row?.isSystem;
}
