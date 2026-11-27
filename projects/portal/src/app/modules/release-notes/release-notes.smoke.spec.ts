import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, Observable, of, Subject } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { ReleaseNotesApi } from './data-access/release-notes.api';
import { PublishedAnswer, ReleaseNoteRow } from './data-access/release-notes.models';
import { ReleaseNoteFormModal } from './release-note-form-modal';
import { ReleaseNotesPage } from './release-notes-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const draft: ReleaseNoteRow = {
  _id: 'n1',
  title: { ar: 'تحديث نوفمبر', en: 'November update' },
  items: [{ kind: 'new', text: { ar: 'قيمة افتراضية للبرامتر', en: 'A default value per parameter' } }],
  state: 'draft',
};
const published: ReleaseNoteRow = {
  _id: 'n2',
  title: { ar: 'تحديث أكتوبر', en: 'October update' },
  items: [{ kind: 'fixed', text: { ar: 'إصلاح', en: 'A fix' } }],
  state: 'published',
  publishedAt: '2026-10-20T10:00:00Z',
  customers: 12,
  users: 143,
};

class FakeApi {
  published: string[] = [];
  list() {
    return of({ items: [draft, published], pagination: null });
  }
  audience() {
    return of({ customers: 12, users: 143 });
  }
  publish(id: string): Observable<PublishedAnswer> {
    this.published.push(id);
    return of({ _id: id, state: 'published', publishedAt: '2026-11-16T10:00:00Z', customers: 12, users: 143 });
  }
  remove() {
    return of(null);
  }
}

class YesConfirm {
  asked: { titleKey: string }[] = [];
  async ask(options: { titleKey: string; action?: () => Promise<unknown> }) {
    this.asked.push(options);
    await options.action?.();
    return true;
  }
}

let fixture: ComponentFixture<unknown> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

const base = () => [
  provideZonelessChangeDetection(),
  ...provideSpaceUiTesting(),
  provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
  provideRouter([]),
  { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
];

async function renderPage(api = new FakeApi(), confirm = new YesConfirm()) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [...base(), { provide: ReleaseNotesApi, useValue: api }, { provide: ConfirmService, useValue: confirm }] as never[],
  });
  const f = TestBed.createComponent(ReleaseNotesPage);
  fixture = f;
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return { f, api, confirm };
}

function renderModal(value: string) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      ...base(),
      provideHttpClient(),
      provideHttpClientTesting(),
      { provide: DIALOG_DATA, useValue: { value } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: () => undefined, closed: EMPTY },
      },
    ] as never[],
  });
  const f = TestBed.createComponent(ReleaseNoteFormModal);
  fixture = f;
  f.detectChanges();
  return f;
}

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

describe('the release notes page', () => {
  it('lists drafts and published notes, and says who a publish reaches', async () => {
    const { f } = await renderPage();
    expect(el(f).textContent).toContain('تحديث نوفمبر');
    expect(el(f).textContent).toContain('تحديث أكتوبر');
    expect(el(f).querySelector('[data-release-notes-audience]')?.textContent).toContain('portal.releaseNotes.audience');
    // Publish is offered on the draft only.
    expect(el(f).querySelectorAll('[data-publish]')).toHaveLength(1);
  });

  it('publish: asks first, then sends that note', async () => {
    const { f, api, confirm } = await renderPage();
    (el(f).querySelector('[data-publish] button') as HTMLButtonElement).click();
    await f.whenStable();
    expect(confirm.asked[0]?.titleKey).toBe('portal.releaseNotes.publishTitle');
    expect(api.published).toEqual(['n1']);
  });
});

describe('the release note form', () => {
  it('renders for a new note, starting with one line to fill in', () => {
    const f = renderModal('new');
    expect(el(f).querySelectorAll('[data-release-note-item]')).toHaveLength(1);
    expect(el(f).querySelector('[data-editing-published]')).toBeNull();
  });

  it('renders a published note with its lines, and warns that an edit reaches the labs at once', async () => {
    const f = renderModal('n2');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('release-notes/n2'))) {
      request.flush({ ...published, items: [...published.items, { kind: 'new', text: { ar: 'جديد', en: 'New' } }] });
    }
    await f.whenStable();
    f.detectChanges();
    expect(el(f).querySelectorAll('[data-release-note-item]')).toHaveLength(2);
    expect(el(f).querySelector('[data-editing-published]')).toBeTruthy();
  });
});

describe('the release notes copy', () => {
  /** Every key under one bundle, dotted. */
  const keys = (node: unknown, prefix = ''): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
      : [prefix];

  it('is in both languages, key for key', () => {
    const ar = keys((arBundle as { portal: { releaseNotes: unknown } }).portal.releaseNotes).sort();
    const en = keys((enBundle as { portal: { releaseNotes: unknown } }).portal.releaseNotes).sort();
    expect(ar.length).toBeGreaterThan(20);
    expect(en).toEqual(ar);
  });
});
