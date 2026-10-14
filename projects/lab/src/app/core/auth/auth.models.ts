import { LocalizedText } from '@space/core-translate';
import { ObjectId } from '../models/lis.models';

/**
 * Auth payloads (API guide section 2). Login is tenant-scoped: the lab's
 * `serviceCode` is part of the credentials, and a wrong username, password or
 * service code all return the same 403 so the three stay indistinguishable.
 */

/** `{ 'visits:create': true }` — a MAP, not an array. */
export type PermissionMap = Record<string, boolean>;

export interface AuthUser {
  _id: ObjectId;
  username: string;
  name: LocalizedText;
  roleId: ObjectId;
  // No `tenantId` — the lab API keeps it in the token, out of every body.
  branchesIds: ObjectId[];
  lastLoginAt?: string | null;
  /** Drives UI visibility only — the server re-checks on every request. */
  perms: PermissionMap;
}

/** The lab the session belongs to. */
export interface AuthTenant {
  _id: ObjectId;
  name: LocalizedText;
  code: string;
  logo: string | null;
}

/** `POST /auth/login` and `POST /auth/refresh` return the same shape. */
export interface LoginResponse {
  access_token: string;
  refresh_token: string;
  user: AuthUser;
  tenant: AuthTenant;
}

export interface LoginCredentials {
  username: string;
  password: string;
  /** The lab's service code — scopes the login to one tenant. */
  serviceCode: string;
}

/** What we persist between reloads, alongside the tokens. */
export interface AuthSession {
  user: AuthUser;
  tenant: AuthTenant;
}
