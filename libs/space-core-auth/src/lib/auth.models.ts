import { LocalizedText } from '@space-core-translate';

/** Map of frozen permission keys (`'vp-33': true`) from the PORTAL catalog. */
export type PermissionMap = Record<string, boolean>;

export interface AuthUser {
  id: number;
  /** Avatar URL. */
  profile: string | null;
  name: string;
  email: string;
  perms: PermissionMap;
}

/** Tenant-level settings + subscription feature flags returned at login. */
export interface TenantSettings {
  name_ar: string;
  name_en: string;
  logo_img: string | null;
  currency: LocalizedText;
  /** Decimal places for money values. */
  accuracy: number;
  timezone: string;
  has_menu: boolean;
  has_stock: boolean;
  has_brands: boolean;
}

export interface LoginResponse {
  access_token: string;
  token_type: 'bearer';
  /**
   * NOTE: despite the name, the backend returns an absolute unix timestamp
   * (seconds), not a duration.
   */
  expires_in: number;
  contact_phone?: string;
  user: AuthUser;
  settings: TenantSettings;
}

export interface LoginCredentials {
  serviceCode: string;
  username: string;
  password: string;
}

/** What we persist between reloads (token is stored separately). */
// export interface AuthSession {
//   user: AuthUser;
//   settings: TenantSettings;
//   expiresAt: number;
// }
export interface AuthSession<TUser = unknown> {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  user: TUser;
}

export interface LoginRequest {
  username: string;
  password: string;
}

export interface RefreshRequest {
  refreshToken: string;
}