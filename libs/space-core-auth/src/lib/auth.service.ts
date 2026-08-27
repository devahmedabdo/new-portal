// /**
//  * Auth state for the ACTIVE workspace. Multiple workspaces (service codes)
//  * stay signed in via AccountsService; switching activates another stored
//  * session and reloads (tenant data, permissions and locale-bound responses
//  * must not leak across workspaces).
//  */
import { Injectable, Signal, computed, inject, signal } from '@angular/core';
import { TokenStorage } from './token-storage';
import { AuthApi } from './auth.api';
import { AuthSession, LoginRequest } from './auth.models';

export class AuthService<TUser = unknown> {
  private readonly api = inject(AuthApi<TUser>);
  private readonly storage = inject(TokenStorage);

  private readonly sessionState = signal<AuthSession<TUser> | null>(null);

  readonly session: Signal<AuthSession<TUser> | null> =
    this.sessionState.asReadonly();

  readonly user = computed(() => this.session()?.user ?? null);

  readonly authenticated = computed(() => !!this.session());

  readonly accessToken = computed(() => this.session()?.accessToken ?? null);

  login(body: LoginRequest) {
    return this.api.login(body);
  }

  refresh() {
    const token = this.storage.refreshToken();
    if (!token) {
      throw new Error('No refresh token.');
    }
    return this.api.refresh(token);
  }

  logout() {
    this.storage.clear();
    this.sessionState.set(null);
    return this.api.logout();
  }

  setSession(session: AuthSession<TUser>) {
    this.storage.save(session.accessToken, session.refreshToken);

    this.sessionState.set(session);
  }

  clear() {
    this.storage.clear();

    this.sessionState.set(null);
  }
}
