import { LocalizedText } from '@space/core-translate';
import { ObjectId } from '../models/admin.models';

/**
 * Admin auth payloads.
 *
 * Unlike the tenant login there is NO `serviceCode`: an admin principal is
 * global and carries no tenantId, so there is nothing to scope the credentials
 * to. A wrong username and a wrong password both come back as the same 403, so
 * the two stay indistinguishable.
 */

/** `{ 'tenants:create': true }` — a MAP, not an array. */
export type PermissionMap = Record<string, boolean>;

export interface AdminUser {
  _id: ObjectId;
  username: string;
  name: LocalizedText;
  roleId: ObjectId;
  isSystem?: boolean;
  lastLoginAt?: string | null;
  /** Drives UI visibility only — the server re-checks on every request. */
  perms: PermissionMap;
}

/** `POST /auth/login` and `POST /auth/refresh` return the same shape. */
export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  user: AdminUser;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

/** What we persist between reloads, alongside the tokens. */
export interface AdminSession {
  token: string;
  /** Single-use: the admin API rotates it on every refresh. */
  refreshToken: string | null;
  user: AdminUser;
}
