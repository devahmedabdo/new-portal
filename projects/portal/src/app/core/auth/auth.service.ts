import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { PermissionsService } from '@space/core-permissions';

import { ApiService } from '../services/api.service';
import {
  AdminSession,
  AdminUser,
  ChangePasswordPayload,
  LoginCredentials,
  LoginResponse,
} from './auth.models';
import { SessionStore } from './session.store';

/**
 * Session lifecycle for the platform portal.
 *
 * Refresh tokens ROTATE: the token sent to `POST /auth/refresh` is burned
 * server-side before a new pair is issued, so both tokens are replaced on every
 * refresh and a consumed token is never retried. `authTokenInterceptor` drives
 * the refresh-on-401 retry; this service owns the state.
 *
 * Changing the password revokes every session server-side, so it ends with a
 * forced logout rather than pretending the current token still works.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly store = inject(SessionStore);
  private readonly permissions = inject(PermissionsService);
  private readonly router = inject(Router);

  private readonly tokenState = signal<string | null>(null);
  private readonly refreshTokenState = signal<string | null>(null);
  private readonly userState = signal<AdminUser | null>(null);

  readonly token = this.tokenState.asReadonly();
  readonly refreshToken = this.refreshTokenState.asReadonly();
  readonly user = this.userState.asReadonly();
  readonly isAuthenticated = computed(
    () => this.tokenState() !== null && this.userState() !== null,
  );

  /**
   * Restore a stored session. Called once from the app initializer, before the
   * router runs, so the auth guard sees the real state instead of a blank one.
   */
  async restore(): Promise<void> {
    await this.store.init();
    const session = await this.store.read();
    if (!session) return;
    this.tokenState.set(session.token);
    this.refreshTokenState.set(session.refreshToken);
    this.userState.set(session.user);
  }

  login(credentials: LoginCredentials): Observable<LoginResponse> {
    return this.api
      .post<LoginResponse>('auth/login', credentials)
      .pipe(tap((response) => void this.storeLogin(response)));
  }

  /**
   * Exchange the refresh token for a new pair. The response is the same shape as
   * login, so the permission map refreshes too — a role edited while the
   * operator was signed in takes effect on the next refresh.
   */
  refresh(): Observable<LoginResponse> {
    const refreshToken = this.refreshTokenState();
    if (!refreshToken) return throwError(() => new Error('No refresh token'));

    return this.api
      .post<LoginResponse>('auth/refresh', { refreshToken })
      .pipe(tap((response) => void this.storeLogin(response)));
  }

  /** Current record straight from the server (no `perms` — that rides the token). */
  profile(): Observable<AdminUser> {
    return this.api.get<AdminUser>('auth/profile');
  }

  /**
   * Rotate the operator's own password. The server revokes every refresh token
   * on success, so the local session is dropped and the user signs in again.
   */
  changePassword(payload: ChangePasswordPayload): Observable<unknown> {
    return this.api.patch('auth/change-password', payload).pipe(
      tap(() => this.forceLogout()),
      catchError((error: unknown) => throwError(() => error)),
    );
  }

  /** Revoke this one session server-side, then drop it locally. */
  logout(): void {
    const refreshToken = this.refreshTokenState();
    if (refreshToken) {
      this.api.post('auth/logout', { refreshToken }).subscribe({ error: () => undefined });
    }
    this.forceLogout();
  }

  /** Revoke every refresh token this operator holds (all devices). */
  logoutAll(): void {
    this.api.post('auth/logout-all').subscribe({
      next: () => this.forceLogout(),
      error: () => this.forceLogout(),
    });
  }

  /** Called when a refresh fails — drop the session and return to login. */
  forceLogout(): void {
    this.tokenState.set(null);
    this.refreshTokenState.set(null);
    this.userState.set(null);
    this.store.clear();
    void this.permissions.clear();
    void this.router.navigate(['/auth/login']);
  }

  private async storeLogin(response: LoginResponse): Promise<void> {
    const session: AdminSession = {
      token: response.access_token,
      refreshToken: response.refresh_token,
      user: response.user,
    };

    this.tokenState.set(session.token);
    this.refreshTokenState.set(session.refreshToken);
    this.userState.set(session.user);
    this.store.write(session);

    // `perms` is a map of permission code -> true; the store keeps it for the
    // `*appHasPerm` directive and the route guards.
    await this.permissions.setFromLoginResponse(response.user.perms ?? {});
  }
}
