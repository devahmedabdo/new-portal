import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { UpdatesPage } from '../../modules/updates/updates-page';
import { newestPublished, ReleaseNote, ReleaseNotesApi } from './release-notes';
import { WhatsNewModal } from './whats-new-modal';
import { WhatsNewService } from './whats-new.service';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const note = (id: string, publishedAt: string): ReleaseNote => ({
  _id: id,
  title: { ar: `تحديث ${id}`, en: `Update ${id}` },
  summary: { ar: 'سطر تمهيدي', en: 'An intro' },
  items: [
    { kind: 'new', text: { ar: 'قيمة افتراضية للبرامتر', en: 'A default value per parameter' } },
    { kind: 'fixed', text: { ar: 'المزارع الجارية', en: 'Running cultures' } },
  ],
  publishedAt,
});
const older = note('n1', '2026-11-01T10:00:00.000Z');
const newer = note('n2', '2026-11-16T10:00:00.000Z');

class FakeApi {
  listAnswer: () => Observable<ReleaseNote[]> = () => of([newer, older]);
  unseenAnswer: () => Observable<ReleaseNote[]> = () => of([newer, older]);
  unseenAsked = 0;
  seen: string[] = [];
  list() {
    return this.listAnswer();
  }
  unseen() {
    this.unseenAsked++;
    return this.unseenAnswer();
  }
  markSeen(upTo: string) {
    this.seen.push(upTo);
    return of({ seenAt: upTo });
  }
}

/** Records what was opened, and closes it when the test says. */
class FakeModal {
  opened: { component: unknown; data: unknown }[] = [];
  private readonly closed$ = new Subject<void>();
  open(component: unknown, config: { data: unknown }) {
    this.opened.push({ component, data: config.data });
    return { closed: this.closed$.asObservable() };
  }
  close() {
    this.closed$.next();
  }
}

const base = () => [
  provideZonelessChangeDetection(),
  ...provideSpaceUiTesting(),
  provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
  provideRouter([]),
];

let fixture: ComponentFixture<unknown> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;

describe('the what\'s new window', () => {
  it('shows every note it is given, each line with its kind', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        ...base(),
        { provide: DIALOG_DATA, useValue: { notes: [newer, older] } },
        {
          provide: DialogRef,
          useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: () => undefined, closed: EMPTY },
        },
      ] as never[],
    });
    const f = TestBed.createComponent(WhatsNewModal);
    fixture = f;
    f.detectChanges();
    expect(el(f).querySelectorAll('[data-release-note]')).toHaveLength(2);
    expect(el(f).querySelectorAll('[data-release-note-item]')).toHaveLength(4);
    expect(el(f).textContent).toContain('تحديث n2');
    expect(el(f).textContent).toContain('lis.releaseNotes.kind.new');
    expect(el(f).querySelector('[data-got-it]')).toBeTruthy();
  });
});

describe('the Updates page', () => {
  async function render(api: FakeApi) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [...base(), { provide: ReleaseNotesApi, useValue: api }] as never[] });
    const f = TestBed.createComponent(UpdatesPage);
    fixture = f;
    f.detectChanges();
    await f.whenStable();
    f.detectChanges();
    return f;
  }

  it('lists every published note', async () => {
    const f = await render(new FakeApi());
    expect(el(f).querySelectorAll('[data-release-note]')).toHaveLength(2);
  });

  it('says when there is none, and when they could not be loaded', async () => {
    const empty = new FakeApi();
    empty.listAnswer = () => of([]);
    expect(el(await render(empty)).querySelector('[data-updates-empty]')).toBeTruthy();

    const failing = new FakeApi();
    failing.listAnswer = () => throwError(() => new Error('offline'));
    expect(el(await render(failing)).querySelector('[data-updates-failed]')).toBeTruthy();
  });
});

describe('WhatsNewService', () => {
  function service(api: FakeApi, modal: FakeModal) {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [...base(), { provide: ReleaseNotesApi, useValue: api }, { provide: ModalService, useValue: modal }] as never[],
    });
    return TestBed.inject(WhatsNewService);
  }

  it('opens once with the unseen notes, and marks them seen up to the newest when it closes', () => {
    const api = new FakeApi();
    const modal = new FakeModal();
    const whatsNew = service(api, modal);
    whatsNew.check();
    whatsNew.check();
    expect(api.unseenAsked).toBe(1);
    expect(modal.opened).toHaveLength(1);
    expect(modal.opened[0].component).toBe(WhatsNewModal);
    expect(api.seen).toEqual([]);
    modal.close();
    expect(api.seen).toEqual(['2026-11-16T10:00:00.000Z']);
  });

  it('opens nothing when there is nothing new, or when asking fails', () => {
    const api = new FakeApi();
    api.unseenAnswer = () => of([]);
    const modal = new FakeModal();
    service(api, modal).check();
    expect(modal.opened).toHaveLength(0);

    const failing = new FakeApi();
    failing.unseenAnswer = () => throwError(() => new Error('offline'));
    service(failing, modal).check();
    expect(modal.opened).toHaveLength(0);
  });

  it('takes the newest date whatever the order', () => {
    expect(newestPublished([older, newer])).toBe('2026-11-16T10:00:00.000Z');
    expect(newestPublished([])).toBeNull();
  });
});

describe('the release notes copy', () => {
  const keys = (node: unknown, prefix = ''): string[] =>
    node && typeof node === 'object'
      ? Object.entries(node).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k))
      : [prefix];

  it('is in both languages, the bell row too', () => {
    type Bundle = { lis: { releaseNotes: unknown; notifications: Record<string, string> } };
    const ar = arBundle as unknown as Bundle;
    const en = enBundle as unknown as Bundle;
    expect(keys(en.lis.releaseNotes).sort()).toEqual(keys(ar.lis.releaseNotes).sort());
    expect(ar.lis.notifications['releaseNote']).toBeTruthy();
    expect(en.lis.notifications['releaseNote']).toBeTruthy();
  });
});
