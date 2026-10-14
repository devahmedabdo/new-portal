import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { of, throwError } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { CompanyProfileApi } from '../data-access/company.api';
import { CompanyProfileStore } from '../data-access/company-profile.store';
import { CompanyProfilePage } from './company-profile-page';

/**
 * Does the company profile page render, and does its save bar behave?
 *
 * ## Why this exists
 *
 * The page was converted from a hand-rolled form with its own `save()` button
 * to `provideFormStore` + `<app-form-save-bar>`. That swap touches every field
 * in the template at once — exactly the shape of edit that has repeatedly
 * shipped broken here, because a template that cannot bind still compiles and
 * still passes `ng build`; it throws while RENDERING and leaves a blank page.
 *
 * So this constructs the page the router would, runs change detection, and
 * asserts what the two requests actually asked for: the bar appears only once
 * something has changed, the change list names fields in human words, and a
 * validation error lands under its own field.
 */

/** Keys render as themselves; this spec is about behaviour, not copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const PROFILE = {
  _id: 'c1',
  name: { ar: 'سيليو بيبر', en: 'Celu Paper' },
  address: { ar: 'السادات', en: 'Sadat' },
  phone: '+201114345007',
  email: 'celupaper@de.com',
  website: 'celupaper.com',
  taxNumber: '448-151-145654',
  commercialRegister: '5599779',
  documentFooter: { ar: 'تذييل', en: 'Footer' },
} as const;

/** No logo, so the page never reaches for bytes that are not there. */
class FakeApi {
  updated: unknown = null;
  /** Set to make the next `update` reject the way the ERP's 422 does. */
  failWith: ApiValidationError | null = null;
  current() {
    return of({ ...PROFILE });
  }
  update(payload: unknown) {
    this.updated = payload;
    if (this.failWith) return throwError(() => this.failWith);
    return of({ ...PROFILE });
  }
  downloadLogo() {
    return of({ body: null });
  }
  uploadLogo() {
    return of({ ...PROFILE });
  }
  deleteLogo() {
    return of({ ...PROFILE });
  }
}

function build(canEdit = true): {
  fixture: ComponentFixture<CompanyProfilePage>;
  api: FakeApi;
} {
  const api = new FakeApi();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: {
          availableLangs: ['ar', 'en'],
          defaultLang: 'ar',
          reRenderOnLangChange: false,
        },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: CompanyProfileApi, useValue: api },
      { provide: CompanyProfileStore, useValue: { invalidate: () => undefined } },
      { provide: PermissionsService, useValue: { has: () => canEdit } },
    ],
  });

  const fixture = TestBed.createComponent(CompanyProfilePage);
  fixture.detectChanges();
  return { fixture, api };
}

/** The page's own store — the save bar reads the same one. */
const storeOf = (fixture: ComponentFixture<CompanyProfilePage>) =>
  (fixture.componentInstance as unknown as { store: any }).store;

const saveBar = (fixture: ComponentFixture<CompanyProfilePage>) =>
  fixture.nativeElement.querySelector('app-form-save-bar');

describe('company profile page', () => {
  let fixture: ComponentFixture<CompanyProfilePage>;

  beforeEach(() => {
    fixture = build().fixture;
  });

  it('renders the loaded form without throwing', () => {
    // Rendered, not merely constructed: the throw would happen here.
    expect(fixture.nativeElement.querySelector('form')).toBeTruthy();
    expect(storeOf(fixture).status()).toBe('loaded');
  });

  it('loads every field onto the form', () => {
    const value = storeOf(fixture).form.getRawValue();
    expect(value.name.ar).toBe('سيليو بيبر');
    expect(value.taxNumber).toBe('448-151-145654');
    expect(value.documentFooter.en).toBe('Footer');
  });

  it('shapes the form like the payload, so one path means one thing', () => {
    // The localized fields are nested groups matching the API body. A flat
    // `nameAr` cannot receive a 422 keyed `name.ar` — see the 422 block below.
    const form = storeOf(fixture).form;
    for (const path of [
      'name.ar',
      'name.en',
      'address.ar',
      'address.en',
      'documentFooter.ar',
      'documentFooter.en',
    ]) {
      expect(form.get(path), `${path} missing`).toBeTruthy();
    }
    // And the flat shape is gone. This is the control a 422 keyed `name.ar`
    // could not reach, which is how the message ended up on the form banner.
    expect(form.get('nameAr')).toBeNull();
  });

  describe('the save bar', () => {
    it('is absent while nothing has changed', () => {
      expect(storeOf(fixture).dirty()).toBe(false);
      expect(saveBar(fixture)).toBeNull();
    });

    it('appears as soon as a field changes', () => {
      storeOf(fixture).form.get('name.ar').setValue('اسم جديد');
      fixture.detectChanges();

      expect(storeOf(fixture).dirty()).toBe(true);
      expect(saveBar(fixture)).not.toBeNull();
    });

    it('goes away again when the change is undone', () => {
      const store = storeOf(fixture);
      store.form.get('name.ar').setValue('اسم جديد');
      fixture.detectChanges();

      store.undo();
      fixture.detectChanges();

      expect(store.dirty()).toBe(false);
      expect(saveBar(fixture)).toBeNull();
    });

    it('names the changed field in words, not by its control path', () => {
      const store = storeOf(fixture);
      store.form.get('name.ar').setValue('اسم جديد');
      fixture.detectChanges();

      const [change] = store.changes();
      // A `{ ar, en }` pair is ONE entry app-wide — `isLeafObject` stops
      // `flatten` descending — so the group, not the leaf, is what is reported.
      expect(change.path).toBe('name');
      // `displays.label()` falls back to the raw path when nothing registered
      // it, so this failing means `appFormFieldRegister` is not on the group.
      expect(change.label).not.toBe('name');
      expect(change.label).toContain('companyProfile');
    });

    it('counts one entry per changed field', () => {
      const store = storeOf(fixture);
      store.form.get('name.ar').setValue('اسم جديد');
      store.form.get('phone').setValue('+20100');
      fixture.detectChanges();

      expect(store.changeCount()).toBe(2);
    });

    it('counts a bilingual pair once, not twice', () => {
      const store = storeOf(fixture);
      store.form.get('name.ar').setValue('اسم جديد');
      store.form.get('name.en').setValue('New name');
      fixture.detectChanges();

      expect(store.changeCount()).toBe(1);
    });
  });

  describe('validation', () => {
    it('accepts an empty email — the server makes every field optional', () => {
      const store = storeOf(fixture);
      store.form.get('email').setValue('');
      fixture.detectChanges();

      // A `required` here would disable Save on a partial save the API accepts.
      expect(store.valid()).toBe(true);
    });

    it('rejects a malformed email and renders the reason under the field', () => {
      const store = storeOf(fixture);
      const email = store.form.get('email');
      email.setValue('not-an-email');
      email.markAsTouched();
      fixture.detectChanges();

      expect(store.valid()).toBe(false);

      // `sa-control` renders `<control-error>` beneath the input.
      const errors = fixture.nativeElement.querySelectorAll('control-error');
      expect(errors.length).toBeGreaterThan(0);
      const text = Array.from(errors)
        .map((el) => (el as HTMLElement).textContent ?? '')
        .join(' ');
      expect(text.trim().length).toBeGreaterThan(0);
    });

    /**
     * The server's 422, exactly as the live endpoint returns it.
     *
     * `PATCH /company-profile` with `{ name: { ar: 123 } }` answers
     * `{"success":false,"message":"Name in Arabic: Must be text",
     *   "errors":{"name.ar":"Must be text"}}` — keyed by the PAYLOAD path. The
     * interceptor turns that into `ApiValidationError`, and
     * `applyServerErrors` resolves each key against the form.
     */
    describe('a 422 from the server', () => {
      const reject = (errors: Record<string, string[]>) => {
        const { fixture: f, api } = build();
        api.failWith = new ApiValidationError('Name in Arabic: Must be text', errors);
        const store = storeOf(f);
        store.form.get('phone').setValue('+20100');
        f.detectChanges();
        store.save();
        f.detectChanges();
        return { fixture: f, store };
      };

      it('lands on the nested control it names, not on the form', () => {
        const { store } = reject({ 'name.ar': ['Must be text'] });

        const control = store.form.get('name.ar');
        expect(control.errors?.['server']).toBe('Must be text');
        // Touched, or `sa-control` renders nothing: it shows errors only for a
        // touched control.
        expect(control.touched).toBe(true);
        // The bug this pins: with a flat `nameAr` the key matched nothing and
        // fell through to here, showing a form-level banner that could not say
        // which box was wrong.
        expect(store.form.errors?.['server']).toBeUndefined();
      });

      it('renders that message under the field', () => {
        const { fixture: f } = reject({ 'name.ar': ['Must be text'] });

        const text = Array.from(
          f.nativeElement.querySelectorAll('control-error'),
        )
          .map((el) => (el as HTMLElement).textContent ?? '')
          .join(' ');
        expect(text).toContain('Must be text');
      });

      it('lands a top-level key on its control too', () => {
        const { store } = reject({ phone: ['Must be text'] });
        expect(store.form.get('phone').errors?.['server']).toBe('Must be text');
      });

      it('still surfaces a key that matches no control, rather than dropping it', () => {
        const { store } = reject({ somethingElse: ['Unknown field'] });
        expect(store.form.errors?.['server']).toBe('Unknown field');
      });
    });
  });

  it('submits the nested shape the API takes, trimmed', () => {
    const { fixture: f, api } = build();
    const store = storeOf(f);
    store.form.get('name.en').setValue('  Celu  ');
    f.detectChanges();

    store.save();

    expect(api.updated).toMatchObject({
      name: { en: 'Celu' },
      taxNumber: '448-151-145654',
    });
  });

  it('keeps the logo out of the change-stack — it saves on its own', () => {
    const store = storeOf(fixture);
    (fixture.componentInstance as unknown as { logoControl: any }).logoControl.setValue(
      new File([new Uint8Array(4)], 'logo.png', { type: 'image/png' }),
    );
    fixture.detectChanges();

    // The bytes went through their own endpoint the moment they were picked;
    // a save bar claiming an unsaved change would be describing a save that
    // has already happened.
    expect(store.dirty()).toBe(false);
  });

  it('shows a read-only logo panel and no save bar without the permission', () => {
    const readOnly = build(false).fixture;
    readOnly.detectChanges();

    expect(readOnly.nativeElement.querySelector('sa-uploader')).toBeNull();
    expect(saveBar(readOnly)).toBeNull();
  });
});
