/**
 * The shapes the HelpDesk API (`portal.retm.sa/api`) speaks.
 *
 * Two conventions hold across all ~75 endpoints, so they live here rather than
 * being restated per module:
 *
 *   list   → `{ items: T[], pagination: { current, per, total } }`
 *   422    → `{ message, errors: { field: string[] } }`
 *
 * Note `pagination.total` counts ROWS, not pages.
 */

/** Every id on this API is a numeric autoincrement; public routes use a uuid. */
export type Id = number;
export type Uuid = string;

export interface HdPagination {
  current: number;
  per: number;
  /** Total ROWS. Page count is `ceil(total / per)`. */
  total: number;
}

/** The envelope every list endpoint returns. */
export interface HdList<T> {
  items: T[];
  pagination: HdPagination;
}

/** A `select/*` endpoint: a flat array, no envelope, no pagination. */
export type HdLookup<T> = T[];

/**
 * One granted permission, as the API sends it.
 *
 * `name` is the code the UI gates on (`vs-162`); `grouping` is the module it
 * belongs to and `title` the Arabic label for the action — together they are
 * enough to render the roles screen's permission picker straight from a login
 * response, with no client-side catalogue to keep in sync.
 */
export interface GrantedPermission {
  id: Id;
  /** `<letters>-<id>`, e.g. `vs-162`. The number is the identity. */
  name: string;
  /** Arabic action label — ادارة / اضافة / حذف / اطلاع … */
  title: string;
  activate: unknown | null;
  /** Module: Sales, Users, Packages, Permissions, Apps, Marketplace, … */
  grouping: string;
}

export interface HdUser {
  id: Id;
  name: string;
  username?: string;
  email: string;
  /** Absolute CDN url under `cdn.retm.sa/portalUsers/`, or null. */
  profile: string | null;
  permissions?: GrantedPermission[];
}

/**
 * `POST auth/login` and `POST auth/refresh` both return this, unwrapped.
 *
 * There is no refresh TOKEN — this is a JWT that refreshes itself: you present
 * the live token to `auth/refresh` and get a new one with a fresh window. Miss
 * the window and the session is simply over.
 */
export interface HdAuthEnvelope {
  access_token: string;
  token_type: 'bearer' | string;
  /** Lifetime in SECONDS from issue — 3600 in practice. */
  expires_in: number;
  user: HdUser;
}

export interface LoginCredentials {
  username: string;
  password: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  email: string;
  password: string;
  password_confirmation: string;
}

export interface ChangePasswordPayload {
  current_password: string;
  password: string;
  password_confirmation: string;
}

/**
 * What we persist between reloads. Deliberately NOT the whole login response:
 * the legacy app stored the user's plaintext password here for "remember me",
 * which is not being carried over.
 */
export interface HdSession {
  token: string;
  user: HdUser;
  /**
   * Epoch ms when the token dies. Persisted because `expires_in` is relative
   * to issue: after a reload there is no other way to know how much of the
   * hour is left, and scheduling a refresh needs that.
   */
  expiresAt: number;
}
