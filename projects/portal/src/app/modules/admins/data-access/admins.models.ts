import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/admin.models';

/**
 * Platform operators and their roles.
 *
 * Both live in their own collections (`admin_users`, `admin_roles`), separate
 * from the tenant-facing users and roles: an admin principal carries no
 * tenantId, and its permission codes come from the ADMIN catalogue. Sharing one
 * collection would let a tenant role be granted platform permissions.
 *
 * Passwords are never returned by any endpoint, and records with
 * `isSystem: true` are locked server-side.
 */

export interface AdminRoleRef {
  _id: ObjectId;
  name: LocalizedText;
}

export interface AdminUserRow extends SoftDeletable {
  username: string;
  name: LocalizedText;
  /** The list populates `role`; the id stays on `roleId`. */
  roleId: ObjectId | AdminRoleRef | null;
  role?: AdminRoleRef | null;
  lastLoginAt?: string | null;
}

export interface AdminUserPayload {
  /** Minimum 3 characters, unique across the platform. Stored lowercase. */
  username: string;
  /** Minimum 8 characters. Create only — see `AdminsApi.setPassword`. */
  password?: string;
  name: LocalizedText;
  roleId: ObjectId;
}

export interface AdminRoleRow extends SoftDeletable {
  name: LocalizedText;
  /** Validated against the ADMIN catalogue — an unknown code is a 422. */
  permissions: string[];
}

export interface AdminRolePayload {
  name: LocalizedText;
  permissions: string[];
}

/** The role id, whether the row embeds the record or just the id. */
export function adminRoleId(user: AdminUserRow | null): ObjectId | null {
  const value = user?.roleId;
  if (!value) return null;
  return typeof value === 'string' ? value : value._id;
}

/** The embedded role, when the list populated it. */
export function adminRole(user: AdminUserRow | null): AdminRoleRef | null {
  if (user?.role) return user.role;
  const value = user?.roleId;
  return value && typeof value !== 'string' ? value : null;
}
