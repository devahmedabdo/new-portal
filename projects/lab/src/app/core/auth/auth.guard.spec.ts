import { Injector, runInInjectionContext, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, UrlTree } from '@angular/router';
import { describe, expect, it } from 'vitest';

import { authGuard, guestGuard } from './auth.guard';
import { AuthService } from './auth.service';

/**
 * Where the guards send a visitor.
 *
 * That they are ON the routes — and in the right ORDER — is checked in
 * `app.routes.spec.ts`: a guard that exists and is not attached is the state
 * this replaced, and one attached to a shell that comes before the login route
 * redirects in a loop. Neither is visible to a test that only calls the
 * function.
 */

/** Runs a guard with a stubbed session, and reports where it sends the visitor. */
function runGuard(guard: () => unknown, signedIn: boolean): true | string {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [{ provide: AuthService, useValue: { isAuthenticated: signal(signedIn) } }] as never[],
  });

  const result = runInInjectionContext(TestBed.inject(Injector), guard as never);
  if (result === true) return true;
  return TestBed.inject(Router).serializeUrl(result as UrlTree);
}

describe('the dashboard authentication guard', () => {
  it('sends a signed-out visitor to the login screen', () => {
    // Every screen behind the shell, including the ones that ask for no
    // permission and therefore used to open to anybody who typed the URL.
    expect(runGuard(authGuard as never, false)).toBe('/auth/login');
  });

  it('lets a signed-in user through', () => {
    expect(runGuard(authGuard as never, true)).toBe(true);
  });

  it('keeps a signed-in user off the login screen', () => {
    expect(runGuard(guestGuard as never, true)).toBe('/');
  });

  it('lets a signed-out visitor reach the login screen', () => {
    expect(runGuard(guestGuard as never, false)).toBe(true);
  });
});
