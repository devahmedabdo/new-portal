import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AuthService } from '../../core/auth/auth.service';
import { LabProfile } from './data-access/lab-profile.models';
import { LabProfilePage } from './lab-profile-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render() {
  const patchTenant = vi.fn();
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
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: AuthService, useValue: { patchTenant } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(LabProfilePage);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController), patchTenant };
}

const PNG = 'data:image/png;base64,iVBORw0KGgo=';

const PROFILE: LabProfile = {
  _id: 't1',
  name: { ar: 'معمل المحور', en: 'Almehwar Lab' },
  code: 'almehwar',
  logo: PNG,
  phone: '0233334444',
  signatures: [
    { _id: 's1', name: 'Dr. Sara Mahmoud', title: 'Laboratory Director', mode: 'image', image: PNG, showOnReport: true },
    { _id: 's2', name: 'Omar Adel', mode: 'text', text: 'Omar Adel, MLS', showOnReport: false },
  ],
};

type Page = {
  store: { dirty(): boolean; save(): void };
  form: { get(path: string): { setValue(value: unknown): void } | null };
};

async function loaded() {
  const context = render();
  for (const request of context.http.match((req) => req.url.endsWith('/lab-profile'))) {
    request.flush(PROFILE);
  }
  await context.fixture.whenStable();
  context.fixture.detectChanges();
  return context;
}

/**
 * The lab profile page, rendered before its data and with it — the signatures
 * are a FormArray seeded after load, which is exactly the kind of branch that
 * throws on render or opens the page already "changed".
 */
describe('the lab profile page', () => {
  it('renders its loading state before the profile arrives', () => {
    const { fixture } = render();
    const host = fixture.nativeElement as HTMLElement;
    // The form container holds its fields back until the load settles. The
    // title is not looked for here: it is the LAYOUT's now, drawn from the
    // route, so it is not in the page's own DOM.
    expect(host.querySelector('sa-loading')).not.toBeNull();
    expect(host.textContent ?? '').not.toContain('lis.labProfile.sections.identity');
  });

  it('seeds the signatures from the profile, and opens clean', async () => {
    const { fixture } = await loaded();
    const host = fixture.nativeElement as HTMLElement;

    // logo + stamp + the one image signature, each on sa-uploader
    expect(host.querySelectorAll('sa-uploader').length).toBe(3);
    // The stored logo shows in its uploader rather than an empty drop zone.
    expect(host.querySelector('sa-uploader img')?.getAttribute('src')).toBe(PNG);
    expect(host.textContent).not.toContain('lis.labProfile.signatures.none');
    expect((fixture.componentInstance as unknown as Page).store.dirty()).toBe(false);
  });

  it('stops offering new signatures at four', async () => {
    const { fixture } = await loaded();
    const page = fixture.componentInstance as unknown as { addSignature(): void };
    page.addSignature();
    page.addSignature();
    page.addSignature();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('lis.labProfile.signatures.limit');
  });

  it('saves trimmed fields, removes a cleared one, and updates the header', async () => {
    const { fixture, http, patchTenant } = await loaded();
    const page = fixture.componentInstance as unknown as Page;

    page.form.get('website')?.setValue('  https://almehwar.example  ');
    page.form.get('logo')?.setValue('');
    page.store.save();

    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/lab-profile'));
    const body = request.request.body as Record<string, any>;
    expect(body['website']).toBe('https://almehwar.example');
    // '' is how the API is told to remove it.
    expect(body['logo']).toBe('');
    expect(body['code']).toBeUndefined();
    expect(body['signatures']).toEqual([
      { _id: 's1', name: 'Dr. Sara Mahmoud', title: 'Laboratory Director', mode: 'image', image: PNG, showOnReport: true },
      { _id: 's2', name: 'Omar Adel', mode: 'text', text: 'Omar Adel, MLS', showOnReport: false },
    ]);

    request.flush({ ...PROFILE, logo: undefined, website: 'https://almehwar.example' });
    await fixture.whenStable();
    expect(patchTenant).toHaveBeenCalledWith({ name: PROFILE.name, logo: null });
  });

  it('seeds the lab’s own fields and saves them — each keeping its key, and only the half its kind uses', async () => {
    const { fixture, http } = render();
    for (const request of http.match((req) => req.url.endsWith('/lab-profile'))) {
      request.flush({
        ...PROFILE,
        customFields: [
          { key: 'cr', label: 'Commercial register', kind: 'text', text: '123456' },
          { key: 'qr', label: 'QR code', kind: 'image', image: PNG },
        ],
      } satisfies LabProfile);
    }
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-custom-field]').length).toBe(2);
    const page = fixture.componentInstance as unknown as Page & { addCustomField(): void };
    expect(page.store.dirty()).toBe(false);

    page.addCustomField();
    page.form.get('customFields.2.label')?.setValue('  Branch code ');
    page.form.get('customFields.2.text')?.setValue(' B-7 ');
    page.store.save();

    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/lab-profile'));
    const [cr, qr, added] = (request.request.body as { customFields: Record<string, unknown>[] }).customFields;
    expect(cr).toEqual({ key: 'cr', label: 'Commercial register', kind: 'text', text: '123456' });
    expect(qr).toEqual({ key: 'qr', label: 'QR code', kind: 'image', image: PNG });
    expect(added).toMatchObject({ label: 'Branch code', kind: 'text', text: 'B-7' });
    // Made up here, in the shape the API accepts.
    expect(String(added['key'])).toMatch(/^[a-z0-9_-]{1,40}$/);
  });
});

/**
 * A large logo is taken and made small enough to store (`inlineImagesAsPicked`
 * in `@lab-shared/reports`) instead of being refused at the picker; the save
 * waits for that rather than sending the file half-way.
 */
describe('a logo picked straight off a phone or a scanner', () => {
  it('is taken up to 15 MB at the picker — the stored size is the library’s to reach', async () => {
    const { fixture } = await loaded();
    const uploader = fixture.debugElement.query(By.css('sa-uploader')).componentInstance as { max_size(): number };
    expect(uploader.max_size()).toBe(15);
  });

  it('is saved once it has been made to fit, never as the file itself', async () => {
    const { fixture, http } = await loaded();
    const page = fixture.componentInstance as unknown as Page;
    const picked = new File([new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10])], 'logo.png', { type: 'image/png' });

    page.form.get('logo')?.setValue(picked);
    page.store.save();
    // Still being read: nothing is sent yet.
    expect(http.match((req) => req.method === 'PATCH')).toHaveLength(0);

    await vi.waitFor(() => {
      const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/lab-profile'));
      expect(String((request.request.body as Record<string, unknown>)['logo'])).toMatch(/^data:image\/png;base64,/);
    });
  });
});
