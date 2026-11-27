import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuthService } from '../../../core/auth/auth.service';
import { DesktopService } from '../../../core/desktop/desktop';
import { ApiService } from '../../../core/services/api.service';
import { Login } from './login';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

type Context = { deployment: 'cloud' | 'offline'; laboratory?: { code: string; name: { ar: string; en: string }; logo: null } };

let fixture: ComponentFixture<Login> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
  localStorage.clear();
});
beforeEach(() => localStorage.clear());

async function render(context: Observable<Context>, desktop = false) {
  const logins: unknown[] = [];
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: ApiService, useValue: { get: () => context } },
      { provide: AuthService, useValue: { login: (body: unknown) => (logins.push(body), of({})) } },
      { provide: DesktopService, useValue: { present: desktop } },
    ] as never[],
  });
  const f = TestBed.createComponent(Login);
  fixture = f;
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return { f, host: f.nativeElement as HTMLElement, logins };
}

function signIn(f: ComponentFixture<Login>) {
  const form = (f.componentInstance as unknown as { form: { controls: Record<string, { setValue(v: string): void }> } }).form;
  form.controls['username'].setValue('owner');
  form.controls['password'].setValue('secret');
  (f.componentInstance as unknown as { login(): void }).login();
}

describe('the login screen and the laboratory’s code', () => {
  it('on a laboratory’s own server: no code to type, the laboratory shown, its code sent', async () => {
    const { f, host, logins } = await render(of({ deployment: 'offline', laboratory: { code: 'alnoor', name: { ar: 'معمل النور', en: 'Al Noor' }, logo: null } }), true);
    expect(host.querySelector('[data-service-code]')).toBeNull();
    expect(host.querySelector('[data-login-laboratory]')?.textContent).toContain('معمل النور');
    signIn(f);
    expect(logins).toEqual([{ serviceCode: 'alnoor', username: 'owner', password: 'secret' }]);
    // Its own server's code is not "remembered" for the cloud.
    expect(localStorage.getItem('space-lab-service-code')).toBeNull();
  });

  it('in a browser on the cloud: the code is asked, as before', async () => {
    const { host } = await render(of({ deployment: 'cloud' }));
    expect(host.querySelector('[data-service-code]')).toBeTruthy();
    expect(host.querySelector('[data-other-laboratory]')).toBeNull();
  });

  it('the desktop app on the cloud: asked once, remembered after — with the way to another laboratory', async () => {
    const first = await render(of({ deployment: 'cloud' }), true);
    expect(first.host.querySelector('[data-service-code]')).toBeTruthy();
    const form = (first.f.componentInstance as unknown as { form: { controls: Record<string, { setValue(v: string): void }> } }).form;
    form.controls['serviceCode'].setValue('alnoor');
    signIn(first.f);
    expect(localStorage.getItem('space-lab-service-code')).toBe('alnoor');

    const next = await render(of({ deployment: 'cloud' }), true);
    expect(next.host.querySelector('[data-service-code]')).toBeNull();
    signIn(next.f);
    expect(next.logins).toEqual([{ serviceCode: 'alnoor', username: 'owner', password: 'secret' }]);

    (next.host.querySelector('[data-other-laboratory] button') as HTMLButtonElement).click();
    next.f.detectChanges();
    expect(next.host.querySelector('[data-service-code]')).toBeTruthy();
  });

  it('a server from before the route: the field, unless this desktop remembers its code', async () => {
    expect((await render(throwError(() => new Error('404')))).host.querySelector('[data-service-code]')).toBeTruthy();
    localStorage.setItem('space-lab-service-code', 'alnoor');
    expect((await render(throwError(() => new Error('404')), true)).host.querySelector('[data-service-code]')).toBeNull();
  });

  it('no longer keeps a password in this browser', async () => {
    localStorage.setItem('password', 'old');
    await render(of({ deployment: 'cloud' }));
    expect(localStorage.getItem('password')).toBeNull();
  });
});
