import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { BehaviorSubject, EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { AuthService } from '../../core/auth/auth.service';
import { Suggestion, SuggestionsApi } from './data-access/suggestions.api';
import { SuggestionFormModal } from './suggestion-form-modal';
import { SuggestionsPage } from './suggestions-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const row = (over: Partial<Suggestion> = {}): Suggestion => ({
  _id: 's1',
  ref: 'ABCDEF',
  kind: 'feature',
  title: 'Monthly report per doctor',
  details: 'Tests per doctor, each month',
  area: 'Reports',
  authorId: 'me',
  authorName: 'منى',
  suggestionState: 'new',
  reply: '',
  doneIn: '',
  answeredAt: null,
  hasImage: false,
  createdAt: '2026-11-29T10:00:00.000Z',
  updatedAt: '2026-11-29T10:00:00.000Z',
  ...over,
});

function configure(api: Partial<SuggestionsApi>, query: Record<string, string> = {}, permissions: string[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: ActivatedRoute, useValue: { queryParamMap: new BehaviorSubject(convertToParamMap(query)), snapshot: { queryParamMap: convertToParamMap(query) } } },
      { provide: AuthService, useValue: { user: signal({ _id: 'me' }) } },
      { provide: PermissionsService, useValue: { has: (p: string) => permissions.includes(p), hasAny: () => true, hasAll: () => true } },
      { provide: SuggestionsApi, useValue: { list: () => of([]), ...api } },
    ] as never[],
  });
}

async function render() {
  const fixture = TestBed.createComponent(SuggestionsPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement };
}

describe('Suggestions — smoke', () => {
  it('lists the laboratory’s suggestions with where each stands and the platform’s answer', async () => {
    configure({ list: () => of([row(), row({ _id: 's2', ref: 'GHJKMN', authorId: 'other', suggestionState: 'planned', reply: 'In the next release' })]) });
    const { el } = await render();
    expect(el.querySelectorAll('[data-suggestion]').length).toBe(2);
    expect(el.querySelector('[data-suggestion="GHJKMN"] [data-state="planned"]')).toBeTruthy();
    expect(el.querySelector('[data-suggestion="GHJKMN"] [data-suggestion-reply]')?.textContent).toContain('In the next release');
    // Its own, still new: may be changed. A colleague's, planned: not.
    expect(el.querySelector('[data-suggestion="ABCDEF"] [data-suggestion-edit]')).toBeTruthy();
    expect(el.querySelector('[data-suggestion="GHJKMN"] [data-suggestion-edit]')).toBeNull();
  });

  it('a manager may change a colleague’s while it is new', async () => {
    configure({ list: () => of([row({ authorId: 'other' })]) }, {}, ['lab-profile:update']);
    const { el } = await render();
    expect(el.querySelector('[data-suggestion-delete]')).toBeTruthy();
  });

  it('opens the one the bell names', async () => {
    configure({ list: () => of([row()]) }, { open: 's1' });
    const { el } = await render();
    expect(el.textContent).toContain('Tests per doctor, each month');
  });

  it('clicked on this page, the bell shows the step it rang for — the list is asked again', async () => {
    let answered = false;
    const query = new BehaviorSubject(convertToParamMap({}));
    configure({ list: () => of([answered ? row({ suggestionState: 'planned', reply: 'In the plan' }) : row()]) });
    TestBed.overrideProvider(ActivatedRoute, { useValue: { queryParamMap: query, snapshot: { queryParamMap: convertToParamMap({}) } } });
    const { fixture, el } = await render();
    expect(el.querySelector('[data-state="new"]')).toBeTruthy();

    answered = true;
    query.next(convertToParamMap({ open: 's1' }));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(el.querySelector('[data-state="planned"]')).toBeTruthy();
    expect(el.querySelector('[data-suggestion-reply]')?.textContent).toContain('In the plan');
  });

  it('says so when there is none yet', async () => {
    configure({});
    const { el } = await render();
    expect(el.querySelector('[data-suggestions-empty]')).toBeTruthy();
  });

  it('withdraws one — after asking', async () => {
    const remove = vi.fn(() => of(undefined));
    configure({ list: () => of([row()]), remove } as never);
    TestBed.overrideProvider(ConfirmService, { useValue: { ask: async (o: { action: () => unknown }) => (await o.action(), true) } });
    const { fixture, el } = await render();
    (el.querySelector('[data-suggestion-delete] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(remove).toHaveBeenCalledWith('s1');
  });

  it('the form sends what was written, and not before a title and details', () => {
    const create = vi.fn(() => of(row()));
    configure({ create } as never);
    const close = vi.fn();
    TestBed.overrideProvider(DIALOG_DATA, { useValue: {} });
    TestBed.overrideProvider(DialogRef, {
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    });
    const fixture = TestBed.createComponent(SuggestionFormModal);
    fixture.detectChanges();
    const form = fixture.componentInstance as unknown as { kind: string; title: string; details: string; area: string; save(): void; ready(): boolean };
    expect(form.ready()).toBe(false);
    form.kind = 'problem';
    form.title = ' Labels cut ';
    form.details = 'The last line is cut';
    form.save();
    expect(create).toHaveBeenCalledWith({ kind: 'problem', title: 'Labels cut', details: 'The last line is cut', area: '', image: null });
    expect(close).toHaveBeenCalled();
  });

  it('has its words in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const s = bundle['lis']['suggestions'];
      for (const state of ['new', 'reviewing', 'planned', 'in_progress', 'done', 'declined']) expect(s.states[state]).toBeTruthy();
      for (const kind of ['feature', 'improvement', 'problem']) expect(s.kinds[kind] && s.placeholders[kind]).toBeTruthy();
      expect(bundle['notification']['suggestion']['changed']).toBeTruthy();
    }
  });
});
