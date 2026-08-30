import { LocalizedText } from '@space-core-translate';
import { ObjectId } from '../models/erp.models';

/**
 * ERP auth payloads.
 *
 * There is NO `serviceCode`, unlike the lab login: one factory, one
 * installation, so there is nothing to scope the credentials to. A wrong
 * username and a wrong password both come back as the same 403, and the screen
 * must not try to infer which half was wrong.
 */

/** `{ 'erp_users:create': true }` — a MAP, not an array. */
export type PermissionMap = Record<string, boolean>;

export interface ErpUser {
  _id: ObjectId;
  username: string;
  name: LocalizedText;
  phone?: string | null;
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
  user: ErpUser;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface ChangePasswordPayload {
  oldPassword: string;
  newPassword: string;
}

/** The role `GET /auth/profile` populates alongside the raw `roleId`. */
export interface ProfileRoleRef {
  _id: ObjectId;
  name: LocalizedText;
}

/** `GET /auth/profile` — the current record, with `role` populated and no `perms`. */
export interface ErpProfile {
  _id: ObjectId;
  username: string;
  name: LocalizedText;
  phone?: string | null;
  status?: string;
  isSystem?: boolean;
  roleId: ObjectId;
  role?: ProfileRoleRef | null;
  /**
   * The employee record this login belongs to, or absent when it belongs to
   * nobody in particular.
   *
   * It is on the PROFILE and not on `ErpUser`: the server builds the login and
   * refresh payload field by field in `buildAuthResponse`, and `employeeId` is
   * not among the fields it copies. `GET /auth/profile` returns the stored
   * document, so that is the only response that carries it.
   *
   * It grants no permissions. A linked user sees their own records only because
   * the client asks for them by id — RBAC still decides what they may reach,
   * and per-employee scoping does not exist in this product.
   */
  employeeId?: ObjectId | null;
  lastLoginAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

/** What we persist between reloads, alongside the tokens. */
export interface ErpSession {
  token: string;
  /** Single-use: the ERP rotates it on every refresh. */
  refreshToken: string | null;
  user: ErpUser;
}
