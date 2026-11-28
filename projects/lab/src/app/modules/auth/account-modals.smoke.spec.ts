import { DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { ModalService } from '@space/ui-modal';
import { of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { UserActions } from '../../core/layout/components/user-actions/user-actions';
import { ChangePasswordModal } from './change-password-modal';
import { MyProfileModal } from './my-profile-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const PROFILE = { _id: 'u1', username: 'mona', name: { ar: 'منى عادل', en: 'Mona Adel' } };

function configure(extra: unknown[] = []) {
  const auth = {
    user: signal(PROFILE),
    tenantInfo: signal({ code: 'almehwar', name: { ar: 'معمل المحور', en: 'Almehwar Lab' } }),
    profile: vi.fn(() => of(PROFILE)),
    updateOwnProfile: vi.fn((payload: unknown) => of({ ...PROFILE, ...(payload as object) })),
    changePassword: vi.fn(() => of(null)),
    refresh: () => of({}),
    logout: () => undefined,
    logoutAll: () => undefined,
    forceLogout: () => undefined,
  };
  const close = vi.fn();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: AuthService, useValue: auth },
      {
        provide: DialogRef,
        useValue: { close, disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>() },
      },
      ...extra,
    ] as never[],
  });
  return { auth, close };
}

async function render<T>(component: Type<T>) {
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, host: fixture.nativeElement as HTMLElement, cmp: fixture.componentInstance as any };
}

/**
 * A person's own account from the header's menu. Rendered, not only typed:
 * a dotted `formControlName` or a missing nested group compiles and then
 * throws while rendering, which leaves an empty dialog (CLAUDE.md).
 */
describe('your own account', () => {
  it('the menu offers your profile and your password, and opens each', async () => {
    const open = vi.fn();
    configure([{ provide: ModalService, useValue: { open } }]);
    const { cmp } = await render(UserActions);
    const menu = { close: vi.fn() };
    await cmp.editProfile(menu);
    expect(open).toHaveBeenLastCalledWith(MyProfileModal, {}, 'center');
    await cmp.changePassword(menu);
    expect(open).toHaveBeenLastCalledWith(ChangePasswordModal, {}, 'center');
    expect(menu.close).toHaveBeenCalledTimes(2);
  });

  it('your profile opens on your name as the server has it, in both languages', async () => {
    const { auth } = configure();
    const { host, cmp } = await render(MyProfileModal);
    expect(auth.profile).toHaveBeenCalled();
    expect(host.querySelector('[data-name-ar]')).not.toBeNull();
    expect(host.querySelector('[data-name-en]')).not.toBeNull();
    expect(cmp.form.getRawValue()).toEqual({ name: { ar: 'منى عادل', en: 'Mona Adel' } });
  });

  it('saves your name trimmed, and closes', async () => {
    const { auth, close } = configure();
    const { cmp, fixture } = await render(MyProfileModal);
    cmp.form.get('name.ar').setValue('  منى أحمد ');
    cmp.form.get('name.en').setValue('Mona Ahmed');
    cmp.form.markAsDirty();
    cmp.store.save();
    await fixture.whenStable();
    expect(auth.updateOwnProfile).toHaveBeenCalledWith({ name: { ar: 'منى أحمد', en: 'Mona Ahmed' } });
    expect(close).toHaveBeenCalled();
  });

  it('a new password needs the current one and six characters', async () => {
    const { auth, close } = configure();
    const { host, cmp, fixture } = await render(ChangePasswordModal);
    expect(host.querySelector('[data-old-password]')).not.toBeNull();
    expect(host.querySelector('[data-new-password]')).not.toBeNull();

    cmp.form.setValue({ oldPassword: '', newPassword: '12345' });
    expect(cmp.form.valid).toBe(false);

    cmp.form.setValue({ oldPassword: 'old-secret', newPassword: '123456' });
    cmp.form.markAsDirty();
    expect(cmp.form.valid).toBe(true);
    cmp.store.save();
    await fixture.whenStable();
    expect(auth.changePassword).toHaveBeenCalledWith({ oldPassword: 'old-secret', newPassword: '123456' });
    expect(close).toHaveBeenCalled();
  });
});
