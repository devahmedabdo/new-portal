import { computed, DOCUMENT, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, catchError, tap, throwError } from 'rxjs';
import { PermissionsService } from '@space/core-permissions';
import { TenantService } from '../tenant/tenant.service';
import { AuthSession, AuthTenant, LoginCredentials, LoginResponse } from './auth.models';
import { AccountsService } from './accounts.service';
import { ApiService } from '../services/api.service';

/**
 * Session lifecycle for the Space LIS (API guide section 2).
 *
 * Refresh tokens ROTATE: the token sent to `/auth/refresh` is revoked and a
 * new pair is issued, so both tokens are replaced on every refresh and a
 * consumed token is never retried. `authTokenInterceptor` drives the
 * refresh-on-401 retry; this service owns the state.
 */
@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly api = inject(ApiService);
  private readonly tenant = inject(TenantService);
  private readonly accounts = inject(AccountsService);
  private readonly permissions = inject(PermissionsService);
  private readonly router = inject(Router);
  private readonly document = inject(DOCUMENT);

  private readonly tokenState = signal<string | null>(null);
  private readonly refreshTokenState = signal<string | null>(null);
  private readonly sessionState = signal<AuthSession | null>(null);

  readonly token = this.tokenState.asReadonly();
  readonly refreshToken = this.refreshTokenState.asReadonly();
  readonly session = this.sessionState.asReadonly();
  readonly user = computed(() => this.sessionState()?.user ?? null);
  readonly tenantInfo = computed(() => this.sessionState()?.tenant ?? null);
  readonly isAuthenticated = computed(
    () => this.tokenState() !== null && this.sessionState() !== null,
  );

  constructor() {
    const code = this.tenant.serviceCode();
    const account = code ? this.accounts.get(code) : null;
    if (account) {
      this.tokenState.set(account.token);
      this.refreshTokenState.set(account.refreshToken ?? null);
      this.sessionState.set(account.session);
    }
  }

  /**
   * Sign into a lab. The tenant pointer switches for the request and is
   * restored on failure (matters when adding a workspace mid-session).
   */
  login(credentials: LoginCredentials): Observable<LoginResponse> {
    const previous = this.tenant.serviceCode();
    this.tenant.setServiceCode(credentials.serviceCode);

    return this.api.post<LoginResponse>('auth/login', credentials).pipe(
      tap((response) => void this.storeLogin(response)),
      catchError((error: unknown) => {
        if (previous) this.tenant.setServiceCode(previous);
        else this.tenant.clear();
        return throwError(() => error);
      }),
    );
  }

  /**
   * Exchange the refresh token for a new pair. The response is the same shape
   * as login, so permissions and the tenant record refresh too.
   */
  refresh(): Observable<LoginResponse> {
    const refreshToken = this.refreshTokenState();
    if (!refreshToken) {
      return throwError(() => new Error('No refresh token'));
    }
    return this.api
      .post<LoginResponse>('auth/refresh', { refreshToken })
      .pipe(tap((response) => void this.storeLogin(response)));
  }

  /** Revoke this one session server-side, then drop it locally. */
  logout(): void {
    const refreshToken = this.refreshTokenState();
    if (refreshToken) {
      this.api
        .post('auth/logout', { refreshToken })
        .subscribe({ error: () => undefined });
    }
    this.forceLogout();
  }

  /** Revoke every refresh token for this user (all devices). */
  logoutAll(): void {
    this.api.post('auth/logout-all').subscribe({
      next: () => this.forceLogout(),
      error: () => this.forceLogout(),
    });
  }

  /** Current user record, straight from the server. */
  profile(): Observable<LoginResponse['user']> {
    return this.api.get<LoginResponse['user']>('auth/profile');
  }

  /**
   * Your own name (`PATCH /auth/profile`). The header reads it from the stored
   * session, so the saved name is written there too — or it would show the old
   * one until the next sign-in.
   */
  updateOwnProfile(payload: { name: { ar: string; en: string } }): Observable<LoginResponse['user']> {
    return this.api.patch<LoginResponse['user']>('auth/profile', payload).pipe(
      tap((saved) => {
        const session = this.sessionState();
        if (!session) return;
        this.persistSession({ ...session, user: { ...session.user, name: saved?.name ?? payload.name } });
      }),
    );
  }

  /**
   * Your own password (`PATCH /auth/change-password`). The server ends EVERY
   * session of the account on success, this one included — so this signs out,
   * rather than letting the next request do it as if something broke.
   */
  changePassword(payload: { oldPassword: string; newPassword: string }): Observable<unknown> {
    return this.api.patch('auth/change-password', payload).pipe(
      tap(() => this.forceLogout()),
      catchError((error: unknown) => throwError(() => error)),
    );
  }

  /** Activate another stored workspace and reload the app. */
  switchAccount(serviceCode: string): void {
    if (!this.accounts.get(serviceCode)) return;
    this.tenant.setServiceCode(serviceCode);
    this.document.defaultView?.location.assign('/');
  }

  /**
   * The lab changed its own profile. The header and every exported document
   * read the lab's name and logo from the stored session, so patch it there
   * — without this they keep showing the old logo until the next sign-in.
   */
  patchTenant(patch: Partial<Pick<AuthTenant, 'name' | 'logo'>>): void {
    const session = this.sessionState();
    if (!session?.tenant) return;
    this.persistSession({ ...session, tenant: { ...session.tenant, ...patch } });
  }

  /** The session in memory AND in the stored accounts, so a reload keeps it. */
  private persistSession(next: AuthSession): void {
    this.sessionState.set(next);

    const code = this.tenant.serviceCode();
    const token = this.tokenState();
    if (code && token) {
      this.accounts.save({
        serviceCode: code,
        token,
        refreshToken: this.refreshTokenState(),
        session: next,
      });
    }
  }

  /** Called when refresh fails — drop the session and return to login. */
  forceLogout(): void {
    const code = this.tenant.serviceCode();
    if (code) this.accounts.remove(code);
    this.tokenState.set(null);
    this.refreshTokenState.set(null);
    this.sessionState.set(null);
    this.permissions.clear();
    this.tenant.clear();
    void this.router.navigate(['/auth/login']);
  }

  private async storeLogin(response: LoginResponse): Promise<void> {
    const session: AuthSession = { user: response.user, tenant: response.tenant };

    this.tokenState.set(response.access_token);
    this.refreshTokenState.set(response.refresh_token);
    this.sessionState.set(session);

    // `perms` is a map of permission code -> true; the store keeps it for the
    // `*appHasPerm` directive and the route guard.
    await this.permissions.setFromLoginResponse(response.user.perms ?? {});

    const code = this.tenant.serviceCode() ?? response.tenant?.code;
    if (code) {
      this.tenant.setServiceCode(code);
      this.accounts.save({
        serviceCode: code,
        token: response.access_token,
        refreshToken: response.refresh_token,
        session,
      });
    }
  }
}
