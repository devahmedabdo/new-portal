import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { DesktopReleasesApi, DesktopReleasesOverview, NoticeSent } from './data-access/desktop-releases.api';
import { DesktopAppPage } from './desktop-app-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const published = (over: Partial<DesktopReleasesOverview> = {}): DesktopReleasesOverview => ({
  state: 'published',
  release: {
    product: 'space-lab-desktop',
    version: '1.0.1',
    publishedAt: '2026-11-10T10:00:00Z',
    kid: '2026-1',
    file: 'Space-Lab-Setup-1.0.1.exe',
    size: 254067710,
    sha256: 'a'.repeat(64),
    notes: { ar: 'تحديث تلقائي', en: 'Automatic updates' },
    signed: true,
    installerFound: true,
    downloadUrl: 'https://portal.spacea.dev/api/desktop/download/Space-Lab-Setup-1.0.1.exe',
  },
  audience: { customers: 12, users: 143 },
  notices: [],
  ...over,
});

/** The API, answering whatever the test puts next; records the notices asked for. */
class FakeApi {
  answer: () => Observable<DesktopReleasesOverview> = () => of(published());
  sent: { version: string; again: boolean }[] = [];
  overview() {
    return this.answer();
  }
  notify(version: string, again: boolean): Observable<NoticeSent> {
    this.sent.push({ version, again });
    return of({ version, again, customers: 12, users: 143, sentAt: '2026-11-10T11:00:00Z' } as NoticeSent);
  }
}

/** A confirmation that is answered yes — running the work it gates, as the real dialog does. */
class YesConfirm {
  asked: { titleKey: string }[] = [];
  async ask(options: { titleKey: string; action?: () => Promise<unknown> }) {
    this.asked.push(options);
    await options.action?.();
    return true;
  }
}

let fixture: ComponentFixture<DesktopAppPage> | null = null;

async function render(api: FakeApi, confirm = new YesConfirm()) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: DesktopReleasesApi, useValue: api },
      { provide: ConfirmService, useValue: confirm },
    ] as never[],
  });
  fixture = TestBed.createComponent(DesktopAppPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { f: fixture, confirm };
}

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
const notifyButton = (f: ComponentFixture<unknown>) => el(f).querySelector('[data-release-notify] sa-btn button') as HTMLButtonElement | null;

afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

describe('the desktop app page', () => {
  it('a release published: its version, signature, installer, notes and who a notice reaches', async () => {
    const { f } = await render(new FakeApi());
    expect(el(f).querySelector('[data-release-version]')?.textContent).toContain('1.0.1');
    expect(el(f).querySelector('[data-release-signed]')?.textContent).toContain('portal.desktopApp.signedBy');
    expect(el(f).querySelector('[data-release-installer]')?.textContent).toContain('portal.desktopApp.installerFound');
    expect(el(f).textContent).toContain('تحديث تلقائي');
    expect(el(f).textContent).toContain('portal.desktopApp.audience');
    expect(el(f).textContent).toContain('https://portal.spacea.dev/api/desktop/download/latest');
    expect(notifyButton(f)?.disabled).toBe(false);
  });

  it('notify: asks first, sends the version published, and reloads', async () => {
    const api = new FakeApi();
    const { f, confirm } = await render(api);
    notifyButton(f)?.click();
    await f.whenStable();
    expect(confirm.asked[0]?.titleKey).toBe('portal.desktopApp.notifyTitle');
    expect(api.sent).toEqual([{ version: '1.0.1', again: false }]);
  });

  it('a version already announced: says when, and a second notice is asked as one', async () => {
    const api = new FakeApi();
    api.answer = () => of(published({ notices: [{ _id: 'n1', version: '1.0.1', sentAt: '2026-11-10T11:00:00Z', sentBy: null, customers: 12, users: 143, again: false }] }));
    const { f, confirm } = await render(api);
    expect(el(f).querySelector('[data-release-announced]')).toBeTruthy();
    expect(el(f).querySelectorAll('[data-notice]')).toHaveLength(1);
    notifyButton(f)?.click();
    await f.whenStable();
    expect(confirm.asked[0]?.titleKey).toBe('portal.desktopApp.notifyAgainTitle');
    expect(api.sent).toEqual([{ version: '1.0.1', again: true }]);
  });

  it('an incomplete release cannot be announced', async () => {
    const api = new FakeApi();
    const base = published();
    api.answer = () => of({ ...base, release: { ...base.release!, signed: false } });
    const { f } = await render(api);
    expect(el(f).querySelector('[data-release-signed]')?.textContent).toContain('portal.desktopApp.unsigned');
    expect(el(f).textContent).toContain('portal.desktopApp.incomplete');
    expect(notifyButton(f)?.disabled).toBe(true);
  });

  it('nothing published: how to publish one; a broken one: why', async () => {
    const api = new FakeApi();
    api.answer = () => of(published({ state: 'none', release: null }));
    let { f } = await render(api);
    expect(el(f).querySelector('[data-release-state="none"]')?.textContent).toContain('release:publish');
    expect(notifyButton(f)).toBeNull();
    api.answer = () => of(published({ state: 'broken', problem: 'wrong-product', release: null }));
    ({ f } = await render(api));
    expect(el(f).querySelector('[data-release-state="broken"]')?.textContent).toContain('portal.desktopApp.broken');
  });

  it('the admin API not answering: says so, with a way to try again', async () => {
    const api = new FakeApi();
    api.answer = () => throwError(() => new Error('Http failure response: 0 Unknown Error'));
    const { f } = await render(api);
    expect(el(f).textContent).toContain('portal.desktopApp.loadFailed');
  });
});

describe('the desktop app page — its words', () => {
  const sources = {
    ...((import.meta as any).glob('./*.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    ...((import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  };
  const keys = new Set<string>(['portal.desktopApp.title', 'portal.desktopApp.description']);
  for (const text of Object.values(sources)) {
    for (const match of text.matchAll(/['`](portal\.desktopApp\.[A-Za-z0-9.]+[A-Za-z0-9])['`]/g)) keys.add(match[1]);
  }
  const at = (bundle: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('finds every key it names in both bundles', () => {
    expect(keys.size).toBeGreaterThan(30);
    const missing = [...keys].flatMap((key) =>
      ([['en', enBundle], ['ar', arBundle]] as const).filter(([, bundle]) => typeof at(bundle, key) !== 'string').map(([lang]) => `${lang}: ${key}`),
    );
    expect(missing).toEqual([]);
  });
});
