import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { buildVersionInterceptor } from '../http/build-version.interceptor';
import { VersionBanner } from '../layout/components/version-banner/version-banner';
import { BuildVersionService } from './build-version.service';
import { VersionedTranslationLoader, translationUrl } from './versioned-translation-loader';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function setup() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(withInterceptors([buildVersionInterceptor])),
      provideHttpClientTesting(),
    ] as never[],
  });
  return { versions: TestBed.inject(BuildVersionService), http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
}

const answering = (body: unknown, ok = true) => (async () => ({ ok, json: async () => body })) as unknown as typeof fetch;

describe('BuildVersionService', () => {
  it('reads the page’s own version, and stays silent without one (the cloud)', async () => {
    const { versions } = setup();
    await versions.load(answering({ version: '1.4.0' }));
    expect(versions.page()).toBe('1.4.0');

    const cloud = setup().versions;
    await cloud.load(answering(null, false));
    expect(cloud.page()).toBeNull();
    await cloud.load((async () => Promise.reject(new Error('offline'))) as unknown as typeof fetch);
    expect(cloud.page()).toBeNull();
  });

  it('learns the server’s version from any answer, a failed one included', () => {
    const { versions, http, backend } = setup();
    http.get('/patients').subscribe();
    backend.expectOne('/patients').flush([], { headers: { 'x-space-version': '1.4.0' } });
    expect(versions.server()).toBe('1.4.0');
    http.get('/visits').subscribe({ error: () => undefined });
    backend.expectOne('/visits').flush({}, { status: 500, statusText: 'x', headers: { 'x-space-version': '1.5.0' } });
    expect(versions.server()).toBe('1.5.0');
  });

  it('reports a mismatch only when both sides name a version and they differ', async () => {
    const { versions } = setup();
    expect(versions.mismatch()).toBe(false);
    versions.server.set('1.5.0');
    expect(versions.mismatch()).toBe(false);
    await versions.load(answering({ version: '1.4.0' }));
    expect(versions.mismatch()).toBe(true);
    versions.server.set('1.4.0');
    expect(versions.mismatch()).toBe(false);
  });

  it('translations are asked for under the page’s version — a new address each build, past any copy kept before', async () => {
    expect(translationUrl('ar', '1.1.2')).toBe('/i18n/ar.json?v=1.1.2');
    expect(translationUrl('en', null)).toBe('/i18n/en.json');

    const { versions, backend } = setup();
    let release!: () => void;
    // The page's version arrives AFTER the translations were asked for: they wait for it.
    const pending = new Promise<void>((resolve) => (release = resolve));
    void versions.load((async () => {
      await pending;
      return { ok: true, json: async () => ({ version: '1.1.2' }) };
    }) as unknown as typeof fetch);
    const loader = TestBed.inject(VersionedTranslationLoader);
    let got: unknown = null;
    loader.getTranslation('ar').subscribe((translation) => (got = translation));
    backend.expectNone('/i18n/ar.json');
    release();
    await new Promise((resolve) => setTimeout(resolve));
    backend.expectOne('/i18n/ar.json?v=1.1.2').flush({ lis: {} });
    expect(got).toEqual({ lis: {} });
  });

  it('in the cloud (no version) the plain address, as before', async () => {
    const { versions, backend } = setup();
    await versions.load(answering(null, false));
    TestBed.inject(VersionedTranslationLoader).getTranslation('en').subscribe();
    await new Promise((resolve) => setTimeout(resolve));
    backend.expectOne('/i18n/en.json').flush({});
  });

  it('the banner says so, and offers the reload', () => {
    const { versions } = setup();
    const fixture = TestBed.createComponent(VersionBanner);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent?.trim()).toBe('');
    versions.page.set('1.4.0');
    versions.server.set('1.5.0');
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('lis.buildVersion.mismatch');
    expect(fixture.nativeElement.textContent).toContain('lis.buildVersion.reload');
  });
});
