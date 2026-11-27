import { HttpClient, HttpErrorResponse, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { ApiError, ApiForbiddenError } from '@space/core-http';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../auth/auth.service';
import { authTokenInterceptor, refreshEndsSession } from './auth-token.interceptor';
import { patientCall } from './patient-call';

/**
 * The refresh-on-401 flow, against a stubbed session.
 *
 * In the app the refresh runs through `errorInterceptor` first, so it fails
 * with an `ApiError`; the raw `HttpErrorResponse` is covered too, because
 * which one arrives depends only on interceptor order.
 */
describe('authTokenInterceptor', () => {
  let http: HttpClient;
  let backend: HttpTestingController;
  let refresh$: Subject<{ access_token: string }>;
  const auth = {
    token: vi.fn(() => 'old'),
    refreshToken: vi.fn(() => 'refresh-token'),
    refresh: vi.fn(),
    forceLogout: vi.fn(),
  };

  beforeEach(() => {
    vi.clearAllMocks();
    refresh$ = new Subject();
    auth.refresh.mockReturnValue(refresh$);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authTokenInterceptor])),
        provideHttpClientTesting(),
        { provide: AuthService, useValue: auth },
      ],
    });
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => backend.verify());

  /** Sends a GET, answers it 401, and returns what reached the caller. */
  function expired(url: string) {
    const seen: { value?: unknown; error?: unknown } = {};
    http.get(url).subscribe({ next: (value) => (seen.value = value), error: (error) => (seen.error = error) });
    const first = backend.expectOne(url);
    expect(first.request.headers.get('Authorization')).toBe('Bearer old');
    first.flush(null, { status: 401, statusText: 'Unauthorized' });
    return seen;
  }

  it('leaves a patient’s request alone: its own token, never the staff one, and no refresh', () => {
    let error: unknown;
    http
      .get('/patient-access/me/visits', { headers: { Authorization: 'Bearer patient' }, context: patientCall() })
      .subscribe({ error: (e) => (error = e) });
    const sent = backend.expectOne('/patient-access/me/visits');
    expect(sent.request.headers.get('Authorization')).toBe('Bearer patient');
    sent.flush(null, { status: 401, statusText: 'Unauthorized' });
    expect(auth.refresh).not.toHaveBeenCalled();
    expect((error as HttpErrorResponse).status).toBe(401);

    // And a public patient route goes with no token at all, though a staff session is open.
    http.get('/patient-access/links/x', { context: patientCall() }).subscribe();
    const open = backend.expectOne('/patient-access/links/x');
    expect(open.request.headers.has('Authorization')).toBe(false);
    open.flush({});
  });

  it('refreshes once and retries with the new token', () => {
    const seen = expired('/visits');
    refresh$.next({ access_token: 'new' });
    refresh$.complete();
    const retry = backend.expectOne('/visits');
    expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
    retry.flush({ ok: true });
    expect(seen.value).toEqual({ ok: true });
    expect(auth.forceLogout).not.toHaveBeenCalled();
  });

  it('keeps the session when the refresh never reached the server', () => {
    const seen = expired('/visits');
    const unreachable = new ApiError('Network error', 0);
    refresh$.error(unreachable);
    expect(seen.error).toBe(unreachable);
    expect(auth.forceLogout).not.toHaveBeenCalled();
  });

  it('keeps the session when the server failed to answer (502 from the proxy)', () => {
    const seen = expired('/visits');
    refresh$.error(new ApiError('Bad gateway', 502));
    expect(seen.error).toBeInstanceOf(ApiError);
    expect(auth.forceLogout).not.toHaveBeenCalled();
  });

  it('ends the session when the server refuses the refresh token', () => {
    expired('/visits');
    refresh$.error(new ApiForbiddenError('Invalid or expired token'));
    expect(auth.forceLogout).toHaveBeenCalledTimes(1);
  });

  it('reads a raw HttpErrorResponse the same way', () => {
    expired('/visits');
    refresh$.error(new HttpErrorResponse({ status: 403, statusText: 'Forbidden' }));
    expect(auth.forceLogout).toHaveBeenCalledTimes(1);
  });

  it('a 403 on the RETRIED request is that request’s, and does not end the session', () => {
    const seen = expired('/roles');
    refresh$.next({ access_token: 'new' });
    refresh$.complete();
    backend.expectOne('/roles').flush({ message: 'not allowed' }, { status: 403, statusText: 'Forbidden' });
    expect(seen.error).toBeInstanceOf(HttpErrorResponse);
    expect(auth.forceLogout).not.toHaveBeenCalled();
  });

  it('requests waiting on a refresh that failed fail too, instead of waiting forever', () => {
    const first = expired('/visits');
    const second = expired('/patients');
    expect(auth.refresh).toHaveBeenCalledTimes(1);
    const unreachable = new ApiError('Network error', 0);
    refresh$.error(unreachable);
    expect(first.error).toBe(unreachable);
    expect(second.error).toBe(unreachable);
  });

  it('requests waiting on a refresh that worked are retried with the new token', () => {
    const first = expired('/visits');
    const second = expired('/patients');
    refresh$.next({ access_token: 'new' });
    refresh$.complete();
    for (const url of ['/visits', '/patients']) {
      const retry = backend.expectOne(url);
      expect(retry.request.headers.get('Authorization')).toBe('Bearer new');
      retry.flush({ url });
    }
    expect(first.value).toEqual({ url: '/visits' });
    expect(second.value).toEqual({ url: '/patients' });
    expect(auth.refresh).toHaveBeenCalledTimes(1);
  });
});

describe('refreshEndsSession', () => {
  it('is a refusal: 400, 401 or 403, in either error form', () => {
    expect(refreshEndsSession(new ApiForbiddenError('x'))).toBe(true);
    expect(refreshEndsSession(new ApiError('wrong token type', 400))).toBe(true);
    expect(refreshEndsSession(new HttpErrorResponse({ status: 401 }))).toBe(true);
  });

  it('is not the server failing to answer', () => {
    for (const status of [0, 429, 500, 502, 503, 504]) {
      expect(refreshEndsSession(new ApiError('x', status))).toBe(false);
    }
    expect(refreshEndsSession(new Error('anything else'))).toBe(false);
  });
});
