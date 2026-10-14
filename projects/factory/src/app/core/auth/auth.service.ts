import { HttpResponse } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { PermissionsService } from '@space/core-permissions';

import { ObjectId } from '../models/erp.models';
import { ApiService } from '../services/api.service';
import {
  ChangePasswordPayload,
  ErpProfile,
  ErpSession,
  ErpUser,
  LoginCredentials,
  LoginResponse,
  OwnProfilePayload,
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

  /**
   * Current record straight from the server.
   *
   * No `perms` here: they arrive once, in the LOGIN response body, and live in
   * the session store from then on. They are deliberately NOT a JWT claim — the
   * token carried all of them until it reached 16 KB and began tripping Node's
   * header limit, so the server now signs an identity and nothing else.
   */
  profile(): Observable<ErpProfile> {
    return this.api.get<ErpProfile>('auth/profile');
  }

  /**
   * Your OWN photo, as a blob (`GET /auth/profile-image`).
   *
   * It exists beside `GET /users/:id/profile-image` because that one is guarded
   * by `erp_users:view` — a storekeeper has no business browsing the user
   * directory and must still see themselves in the header. This route takes no
   * id at all: the server resolves the recipient from the token, so it can only
   * ever return your own.
   *
   * A blob and not an `img src`: the endpoint is authenticated, so a bare url in
   * a tag would arrive with no bearer token, and it is served as an attachment
   * rather than inline because rendering uploaded bytes in the app's own origin
   * is how a stored-XSS lands. Revoke the object url when done with it.
   *
   * `4xx` when there is no photo, which is the ordinary case — check
   * `user()?.profileImage` before calling.
   */
  ownProfileImage(): Observable<HttpResponse<Blob>> {
    return this.api.download('auth/profile-image');
  }

  /**
   * Your own display name and phone (`PATCH /auth/profile`).
   *
   * No permission gates it — how you are presented is not a privilege a role
   * grants — and it is the ONLY way the seeded super-admin can be given a real
   * name at all: that account is an `isSystem` record, so `PATCH /users/:id`
   * refuses every write to it, correctly and permanently.
   *
   * It deliberately cannot carry `roleId`, `username`, `status` or `isSystem`.
   * The server drops them, and sending them would only look like they worked.
   */
  updateOwnProfile(payload: OwnProfilePayload): Observable<ErpProfile> {
    return this.api
      .patch<ErpProfile>('auth/profile', payload)
      .pipe(tap((profile) => this.mergeIntoSession(profile)));
  }

  /**
   * Sets your own photo (`POST /auth/profile-image`, multipart, field `file`).
   *
   * The self-service half of `POST /users/:id/profile-image`, which needs
   * `erp_users:update` and refuses a system record.
   *
   * `Content-Type` is left to the browser: setting it by hand omits the
   * multipart boundary, and the server then reads no file at all.
   */
  uploadOwnProfileImage(file: File): Observable<ErpProfile> {
    const body = new FormData();
    body.append('file', file);
    return this.api
      .post<ErpProfile>('auth/profile-image', body)
      .pipe(tap((profile) => this.mergeIntoSession(profile)));
  }

  /** Removes your own photo, keeping the login. */
  removeOwnProfileImage(): Observable<ErpProfile> {
    return this.api
      .delete<ErpProfile>('auth/profile-image')
      .pipe(tap((profile) => this.mergeIntoSession(profile)));
  }

  /**
   * Folds a fresh profile into the stored session.
   *
   * Field by field, and only the fields a self edit can change: the session's
   * `perms` map came from the LOGIN response and the profile has no such
   * property, so assigning the profile wholesale would silently empty it and
   * hide half the app until the next sign-in.
   *
   * Written back to the store as well as the signal, or a reload would show the
   * old name again.
   */
  private mergeIntoSession(profile: ErpProfile): void {
    const current = this.userState();
    if (!current) return;

    const updated: ErpUser = {
      ...current,
      name: profile.name ?? current.name,
      phone: profile.phone ?? null,
      profileImage: profile.profileImage ?? null,
    };

    this.userState.set(updated);

    const token = this.tokenState();
    const refreshToken = this.refreshTokenState();
    if (token && refreshToken) {
      this.store.write({ token, refreshToken, user: updated });
    }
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
