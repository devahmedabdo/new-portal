import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { PermissionsService } from '@space-core-permissions';

import { ObjectId } from '../models/erp.models';
import { ApiService } from '../services/api.service';
import {
  ChangePasswordPayload,
  ErpProfile,
  ErpSession,
  ErpUser,
  LoginCredentials,
  LoginResponse,
} from './auth.models';
import { SessionStore } from './session.store';

/**
 * Session lifecycle for the factory ERP.
 *
 * Refresh tokens ROTATE: the token sent to `POST /auth/refresh` is burned
 * server-side before a new pair is issued, so both tokens are replaced on every
 * refresh and a consumed token is never retried. `authTokenInterceptor` drives
 * the refresh-on-401 retry; this service owns the state.
 *
 * Changing the password revokes every session — including the one that made the
 * call — so it ends with a forced logout rather than pretending the current
 * token still works.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly store = inject(SessionStore);
  private readonly permissions = inject(PermissionsService);
  private readonly router = inject(Router);

  private readonly tokenState = signal<string | null>(null);
  private readonly refreshTokenState = signal<string | null>(null);
  private readonly userState = signal<ErpUser | null>(null);
  private readonly employeeIdState = signal<ObjectId | null>(null);

  readonly token = this.tokenState.asReadonly();
  readonly refreshToken = this.refreshTokenState.asReadonly();
  readonly user = this.userState.asReadonly();

  /**
   * The employee record this login belongs to, or null when it belongs to
   * nobody — which is the normal case. Most of a mill's headcount has an
   * employee record and no login at all.
   *
   * Sourced from `GET /auth/profile`, NOT from the login response: the server
   * assembles that payload field by field and does not copy `employeeId` into
   * it. Every "my payslips" / "my leave" screen keys off this, and a login
   * without it must hide those menus rather than call the endpoints with an
   * empty id.
   */
  readonly linkedEmployeeId = this.employeeIdState.asReadonly();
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
    this.loadLinkedEmployee();
  }

  /**
   * Cache which employee this login is, if any.
   *
   * Fire-and-forget: nothing on screen blocks on it, and a failure just leaves
   * the self-service menus hidden — which is the same as the (far more common)
   * case of a login that belongs to nobody.
   */
  private loadLinkedEmployee(): void {
    this.profile().subscribe({
      next: (profile) => this.employeeIdState.set(profile.employeeId ?? null),
      error: () => this.employeeIdState.set(null),
    });
  }

  login(credentials: LoginCredentials): Observable<LoginResponse> {
    return this.api
      .post<LoginResponse>('auth/login', credentials)
      .pipe(tap((response) => void this.storeLogin(response)));
  }

  /**
   * Exchange the refresh token for a new pair. The response is the same shape as
   * login, so the permission map refreshes too — a role edited while somebody
   * was signed in takes effect on their next refresh without a new sign-in.
   */
  refresh(): Observable<LoginResponse> {
    const refreshToken = this.refreshTokenState();
    if (!refreshToken) return throwError(() => new Error('No refresh token'));

    return this.api
      .post<LoginResponse>('auth/refresh', { refreshToken })
      .pipe(tap((response) => void this.storeLogin(response)));
  }

  /** Current record straight from the server (no `perms` — that rides the token). */
  profile(): Observable<ErpProfile> {
    return this.api.get<ErpProfile>('auth/profile');
  }

  /**
   * Rotate the user's own password. The server revokes every refresh token on
   * success, so the local session is dropped and they sign in again.
   *
   * An administrator resetting SOMEBODY ELSE's password is a different call —
   * `PATCH /users/:id/password`, on `UsersApi`.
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

  /** Revoke every refresh token this user holds (all devices). */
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
    this.employeeIdState.set(null);
    this.store.clear();
    void this.permissions.clear();
    void this.router.navigate(['/auth/login']);
  }

  private async storeLogin(response: LoginResponse): Promise<void> {
    const session: ErpSession = {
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

    // The login payload has no employeeId, so it is fetched separately.
    this.loadLinkedEmployee();
  }
}
