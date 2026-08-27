import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { PermissionsService } from '@space-core-permissions';
import { Observable, tap } from 'rxjs';

import { ApiService } from '../http/api.service';
import {
  ChangePasswordPayload,
  ForgotPasswordRequest,
  HdAuthEnvelope,
  HdSession,
  HdUser,
  LoginCredentials,
  ResetPasswordRequest,
} from '../models/hd.models';
import { toPermissionMap } from '../permissions/perm-keys';
import { SessionStore } from './session.store';

/** Refresh this long before the token dies, so a slow round trip still lands. */
const REFRESH_MARGIN_MS = 60_000;

/** setTimeout clamps above ~24.8 days; the token's hour is nowhere near it. */
const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Session lifecycle for the HelpDesk portal.
 *
 * This is a self-refreshing JWT: there is no refresh token, and the access
 * token lives one hour (`expires_in: 3600`). You present the LIVE token to
 * `POST auth/refresh` and get a new one with a fresh window — miss the window
 * and the session is simply over, because nothing else can prove who you are.
 *
 * So the refresh is scheduled rather than reactive. Waiting for a 401 would be
 * too late by definition, and would log the user out mid-sentence once an hour.
 * `error.interceptor.ts` still ends the session on a 401 as the backstop.
 *
 * Two legacy behaviours are deliberately NOT carried over:
 * - "remember me" wrote the user's plaintext password into localStorage.
 * - the session was "encrypted" with a hardcoded key compiled into the bundle.
 *   `SessionStore` uses a non-extractable AES-GCM key instead.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly store = inject(SessionStore);
  private readonly permissions = inject(PermissionsService);
  private readonly router = inject(Router);

  private readonly tokenState = signal<string | null>(null);
  private readonly userState = signal<HdUser | null>(null);
  private readonly expiresAtState = signal<number>(0);

  private refreshTimer: ReturnType<typeof setTimeout> | null = null;

  readonly token = this.tokenState.asReadonly();
  readonly user = this.userState.asReadonly();
  /** Epoch ms the current token dies at; `0` when signed out. */
  readonly expiresAt = this.expiresAtState.asReadonly();
  readonly isAuthenticated = computed(
    () => this.tokenState() !== null && this.userState() !== null,
  );

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clearTimer());
  }

  /**
   * Restore a stored session. Called once from the app initializer, before the
   * router runs, so the auth guard sees the real state instead of a blank one.
   *
   * A session whose hour has already passed is dropped here rather than left
   * for the first request to discover — restoring it would flash the app and
   * then bounce to login.
   */
  async restore(): Promise<void> {
    await this.store.init();
    const session = await this.store.read();
    if (!session) return;

    if (session.expiresAt && session.expiresAt <= Date.now()) {
      this.store.clear();
      return;
    }

    this.tokenState.set(session.token);
    this.userState.set(session.user);
    this.expiresAtState.set(session.expiresAt ?? 0);
    this.scheduleRefresh();
  }

  login(credentials: LoginCredentials): Observable<HdAuthEnvelope> {
    return this.api
      .post<HdAuthEnvelope>('auth/login', credentials)
      .pipe(tap((response) => void this.adopt(response)));
  }

  /**
   * Exchange the live token for a fresh one. The response is the same envelope
   * as login, so the permission map is rebuilt too — a role edited mid-session
   * takes effect on the next refresh rather than at the next sign-in.
   */
  refresh(): Observable<HdAuthEnvelope> {
    return this.api
      .post<HdAuthEnvelope>('auth/refresh', {})
      .pipe(tap((response) => void this.adopt(response)));
  }

  profile(): Observable<HdUser> {
    return this.api.get<HdUser>('auth/profile');
  }

  updateProfile(payload: Partial<HdUser>): Observable<HdUser> {
    return this.api
      .post<HdUser>('auth/profile', payload)
      .pipe(tap((user) => this.userState.update((current) => ({ ...current, ...user }) as HdUser)));
  }

  changePassword(payload: ChangePasswordPayload): Observable<unknown> {
    return this.api.post('auth/password', payload);
  }

  /** Step one of the reset flow: ask for the email carrying the reset link. */
  requestPasswordReset(payload: ForgotPasswordRequest): Observable<{ success?: boolean }> {
    return this.api.post<{ success?: boolean }>('auth/forgot-password', payload);
  }

  /** Step two: same endpoint, but carrying the token from the emailed link. */
  resetPassword(payload: ResetPasswordRequest): Observable<unknown> {
    return this.api.post('auth/forgot-password', payload);
  }

  /** Tell the server, then drop the session locally either way. */
  logout(): void {
    this.api.post('auth/logout').subscribe({
      next: () => this.forceLogout(),
      error: () => this.forceLogout(),
    });
  }

  /** Drop the session without calling the server — used on 401. */
  forceLogout(): void {
    this.clearTimer();
    this.tokenState.set(null);
    this.userState.set(null);
    this.expiresAtState.set(0);
    this.store.clear();
    this.permissions.clear();
    void this.router.navigate(['/auth/login']);
  }

  private async adopt(response: HdAuthEnvelope): Promise<void> {
    // `expires_in` is seconds from issue. Fall back to the observed hour if a
    // deployment ever omits it, rather than treating the token as immortal.
    const lifetimeMs = (Number(response.expires_in) || 3600) * 1000;

    const session: HdSession = {
      token: response.access_token,
      user: response.user,
      expiresAt: Date.now() + lifetimeMs,
    };

    this.tokenState.set(session.token);
    this.userState.set(session.user);
    this.expiresAtState.set(session.expiresAt);
    this.store.write(session);
    this.scheduleRefresh();

    // The API sends granted codes as `[{ name: 'vs-162', … }]`; the store holds
    // the flattened map that `*appHasPerm` and the route guards read.
    await this.permissions.setFromLoginResponse(toPermissionMap(response.user?.permissions));
  }

  private scheduleRefresh(): void {
    this.clearTimer();

    const dueIn = this.expiresAtState() - Date.now() - REFRESH_MARGIN_MS;
    if (dueIn <= 0 || dueIn > MAX_TIMEOUT_MS) return;

    this.refreshTimer = setTimeout(() => {
      // A failure here means the window closed; the interceptor's 401 handling
      // takes it from there on the next request the user makes.
      this.refresh().subscribe({ error: () => undefined });
    }, dueIn);
  }

  private clearTimer(): void {
    if (this.refreshTimer === null) return;
    clearTimeout(this.refreshTimer);
    this.refreshTimer = null;
  }
}
