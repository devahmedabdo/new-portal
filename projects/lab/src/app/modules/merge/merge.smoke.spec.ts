import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { ModalService } from '@space/ui-modal';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../app.routes';
import { MENUS, menuLinks } from '../../core/navigation/menus';
import { MergeApi } from './data-access/merge.api';
import { MergeKind, MergeReview, PatientReviewRecord } from './data-access/merge.models';
import { DuplicateGroups } from './duplicate-groups';
import { MergeHistory, MergeHistoryModal } from './merge-history';
import { MERGE_DONE, MERGE_KIND } from './merge-kind';
import { MergePage } from './merge-page';
import { MergeReviewModal } from './merge-review-modal';
import { MergeAllModal } from './merge-all-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const record = (id: string, extra: Partial<PatientReviewRecord> = {}): PatientReviewRecord => ({
  _id: id,
  code: `P-0000${id}`,
  name: 'نضال نبهان',
  gender: 'male' as PatientReviewRecord['gender'],
  dateOfBirth: '1980-01-01T00:00:00.000Z',
  insuranceCompany: null,
  status: 'active',
  createdAt: '2020-01-01T00:00:00.000Z',
  restored: true,
  holds: { visits: Number(id), results: 2, invoices: 1 },
  firstVisitAt: '2020-01-01T00:00:00.000Z',
  lastVisitAt: '2021-01-01T00:00:00.000Z',
  ...extra,
});

function configure(kind: MergeKind, api: Partial<Record<keyof MergeApi, unknown>> = {}, extra: unknown[] = []): void {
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
      provideRouter([{ path: 'merge', component: MergePage, data: { mergeKind: kind } }]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      {
        provide: MergeApi,
        useValue: {
          duplicates: () => of({ items: [], pagination: null }),
          history: () => of({ items: [], pagination: null }),
          review: () => of({ records: [], missing: [] }),
          merge: () => of({}),
          ...api,
        },
      },
      ...extra,
    ] as never[],
  });
}

function dialog(data: unknown, close = vi.fn()): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: data },
    {
      provide: DialogRef,
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    },
  ];
}

describe('the merge screens', () => {
  it('have a route of their own for each kind, and a card on the Data menu', () => {
    const shell = routes.find((route) => route.path === '' && !!route.children)!.children ?? [];
    for (const kind of ['patients', 'doctors']) {
      const route = shell.find((candidate) => candidate.path === `merge/${kind}`);
      expect(route?.data?.['mergeKind']).toBe(kind);
      expect(menuLinks(MENUS.settings).some((link) => link.link === `/merge/${kind}`)).toBe(true);
    }
  });

  for (const kind of ['patients', 'doctors'] as const) {
    it(`renders the ${kind} page, told which by its route`, async () => {
      configure(kind);
      const harness = await RouterTestingHarness.create();
      await harness.navigateByUrl('/merge', MergePage);
      harness.detectChanges();
      expect(harness.routeNativeElement?.querySelector(`[data-merge-page="${kind}"]`)).toBeTruthy();
      // The list itself, not only the panel around it: a tab whose content never renders looks just like this.
      expect(harness.routeNativeElement?.querySelector(`[data-merge-page="${kind}"] [data-duplicate-groups]`)).toBeTruthy();
    });

    it(`renders the ${kind} duplicates list and the history`, () => {
      configure(kind, {}, [
        { provide: MERGE_KIND, useValue: kind },
        { provide: MERGE_DONE, useValue: new Subject() },
      ]);
      for (const component of [DuplicateGroups, MergeHistory]) {
        const fixture = TestBed.createComponent(component as never);
        fixture.detectChanges();
        expect(fixture.nativeElement).toBeTruthy();
      }
      // «دمج الكل» is the whole list's, on its toolbar — not a row's.
      const list = TestBed.createComponent(DuplicateGroups);
      list.detectChanges();
      expect(list.nativeElement.querySelector('[data-groups-merge-all]')).toBeTruthy();
      expect(list.nativeElement.querySelector('[data-group-merge-all]')).toBeNull();
    });
  }

  it('renders a past merge with each merged record as it was', () => {
    configure('patients', {}, dialog({
      kind: 'patients',
      row: {
        _id: 'h1',
        kind: 'patient',
        kept: { _id: '1', name: 'نضال نبهان', code: 'P-00001' },
        before: { phone: null },
        merged: [{ _id: '2', name: 'نضال نبهان', code: 'P-00002', snapshot: { phone: '0599', gender: 'male', dateOfBirth: '1980-01-01T00:00:00Z' } }],
        moved: { visits: 3 },
        by: null,
        createdAt: '2026-12-01T10:00:00Z',
      },
    }));
    const fixture = TestBed.createComponent(MergeHistoryModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('0599');
  });

  it('starts a review with nothing ticked, and merges only what is ticked, after the confirm step', async () => {
    const review: MergeReview<PatientReviewRecord> = {
      records: [record('1'), record('3', { phone: '0599123456' }), record('2', { gender: 'female' as PatientReviewRecord['gender'] })],
      missing: [],
    };
    const merge = vi.fn(() => of({ kept: { _id: '3', name: 'نضال نبهان', code: 'P-00003' }, merged: 1, moved: { visits: 1 }, history: 'h' }));
    const close = vi.fn();
    configure('patients', { review: () => of(review), merge }, dialog({ kind: 'patients', ids: ['1', '2', '3'] }, close));
    const fixture = TestBed.createComponent(MergeReviewModal);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const modal = fixture.componentInstance as unknown as {
      keepId(): string | null;
      merging(): unknown[];
      tick(id: string, on: boolean): void;
      keep(id: string): void;
      toConfirm(): void;
      sure: { set(value: boolean): void };
      merge(): void;
    };

    // The one with the most visits starts as kept; nothing is ticked whatever the names say.
    expect(modal.keepId()).toBe('3');
    expect(modal.merging()).toEqual([]);
    expect(element.querySelectorAll('[data-merge-record]').length).toBe(3);

    modal.keep('1');
    modal.tick('2', true);
    fixture.detectChanges();
    // A man and a woman: the loudest warning there is.
    expect(element.querySelector('[data-merge-warning="mixedSex"]')).toBeTruthy();
    modal.tick('2', false);
    modal.tick('3', true);
    fixture.detectChanges();
    expect(element.querySelector('[data-merge-warning="mixedSex"]')).toBeNull();

    modal.toConfirm();
    fixture.detectChanges();
    expect(element.querySelector('[data-merge-confirm]')).toBeTruthy();

    // Not until the person says they checked.
    modal.merge();
    expect(merge).not.toHaveBeenCalled();
    modal.sure.set(true);
    modal.merge();
    // Keep 1, fold 3 into it; the phone only 3 had comes with it.
    expect(merge).toHaveBeenCalledWith('patients', { keep: '1', merge: ['3'], profile: { phone: '0599123456' } });
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ merged: 1 }));
  });

  it('gives files of both sexes the sex with the most visits, with no question, and no counts columns', () => {
    // Visits = the id: the man's file holds 6, the woman's two hold 4 + 5 = 9 → female.
    const review: MergeReview<PatientReviewRecord> = {
      records: [
        record('6'),
        record('4', { gender: 'female' as PatientReviewRecord['gender'] }),
        record('5', { gender: 'female' as PatientReviewRecord['gender'] }),
      ],
      missing: [],
    };
    const merge = vi.fn(() => of({ kept: { _id: '6', name: 'نضال نبهان', code: 'P-00006' }, merged: 2, moved: {}, history: 'h' }));
    configure('patients', { review: () => of(review), merge }, dialog({ kind: 'patients', ids: ['6', '4', '5'] }));
    const fixture = TestBed.createComponent(MergeReviewModal);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    // The owner, 2026-12-01: no visits / results / invoices / last-visit columns in this table.
    expect(element.querySelector('[data-merge-records]')?.textContent).not.toContain('lis.merge.holds.visits');
    expect(element.querySelector('[data-merge-records]')?.textContent).not.toContain('lis.merge.lastVisit');
    expect(element.querySelector('[data-merge-all]')).toBeNull();

    const modal = fixture.componentInstance as unknown as { tickAll(on: boolean): void; toConfirm(): void; sure: { set(value: boolean): void }; merge(): void };
    modal.tickAll(true);
    modal.toConfirm();
    fixture.detectChanges();
    expect(element.querySelector('[data-merge-confirm-sex]')).toBeTruthy();
    modal.sure.set(true);
    modal.merge();
    expect(merge).toHaveBeenCalledWith('patients', { keep: '6', merge: ['4', '5'], profile: { gender: 'female' } });
  });

  it('«دمج الكل» on the list says what it will do, waits for the box, then follows the run', () => {
    const preview = { groups: 5432, files: 14458, merged: 9026, mixedSex: 140 };
    const startAll = vi.fn(() => of({ _id: 'j', kind: 'patient', filters: {}, state: 'done', total: 5432, done: 5432, merged: 9026, skipped: 0, failed: 0, errors: [], createdAt: '' }));
    configure('patients', { latestJob: () => of(null), allPreview: () => of(preview), startAll }, dialog({ kind: 'patients', filters: { gender: 'male' } }));
    const fixture = TestBed.createComponent(MergeAllModal);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('[data-merge-all-preview]')).toBeTruthy();
    expect(element.querySelector('[data-merge-all-mixed]')).toBeTruthy();

    const modal = fixture.componentInstance as unknown as { start(): void; sure: { set(value: boolean): void } };
    modal.start();
    expect(startAll).not.toHaveBeenCalled();
    modal.sure.set(true);
    modal.start();
    fixture.detectChanges();
    expect(startAll).toHaveBeenCalledWith('patients', { gender: 'male' });
    expect(element.querySelector('[data-merge-all-progress]')).toBeTruthy();
  });

  it('opened again while a run goes on, shows the run and offers no second start', () => {
    const running = { _id: 'j', kind: 'patient', filters: {}, state: 'running', total: 100, done: 40, merged: 50, skipped: 0, failed: 0, errors: [], createdAt: '' };
    const allPreview = vi.fn(() => of({ groups: 1, files: 2, merged: 1, mixedSex: 0 }));
    configure('patients', { latestJob: () => of(running), allPreview }, dialog({ kind: 'patients', filters: {} }));
    const fixture = TestBed.createComponent(MergeAllModal);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-merge-all-progress]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-merge-all-start]')).toBeNull();
    expect(allPreview).not.toHaveBeenCalled();
    fixture.destroy();
  });

  it('opens a review by hand empty, without asking the server for nothing', () => {
    const review = vi.fn(() => of({ records: [], missing: [] }));
    configure('doctors', { review }, dialog({ kind: 'doctors', ids: [] }));
    const fixture = TestBed.createComponent(MergeReviewModal);
    fixture.detectChanges();
    expect(review).not.toHaveBeenCalled();
    expect(fixture.nativeElement.querySelector('[data-merge-add]')).toBeTruthy();
  });
});
