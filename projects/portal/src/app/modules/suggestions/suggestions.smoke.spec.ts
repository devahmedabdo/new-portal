import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { SuggestionCountsService } from '../../core/errors/suggestion-counts.service';
import { SuggestionRow, SuggestionsApi } from './data-access/suggestions.api';
import { SuggestionAnswerModal } from './suggestion-answer-modal';
import { SuggestionsPage } from './suggestions-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const row: SuggestionRow = {
  _id: 's1',
  ref: 'ABCDEF',
  kind: 'feature',
  title: 'Monthly report per doctor',
  details: 'Tests per doctor each month',
  area: 'Reports',
  authorId: 'u1',
  authorName: 'منى',
  suggestionState: 'new',
  reply: '',
  internalNote: '',
  doneIn: '',
  answeredAt: null,
  hasImage: false,
  createdAt: '2026-11-29T10:00:00.000Z',
  tenantId: 't1',
  source: 'cloud',
  customer: { code: 'alnour', name: { ar: 'النور', en: 'Al Nour' }, hosting: 'cloud' },
};

function configure(api: Partial<SuggestionsApi>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: SuggestionsApi, useValue: { list: () => of([row]), ...api } },
      { provide: SuggestionCountsService, useValue: { refresh: vi.fn(), fresh: () => 0 } },
    ] as never[],
  });
}

describe('Customer suggestions — smoke', () => {
  it('lists the suggestions, and filters by step', async () => {
    const list = vi.fn(() => of([row]));
    configure({ list });
    const fixture = TestBed.createComponent(SuggestionsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-portal-suggestion="ABCDEF"]')?.textContent).toContain('Monthly report per doctor');
    // The laboratory's own design: its steps and its state pill, in the lab's colours.
    expect(el.querySelectorAll('[data-portal-suggestion="ABCDEF"] [data-portal-suggestion-steps] li').length).toBe(5);
    expect(el.querySelector('[data-portal-suggestion="ABCDEF"] [data-state="new"]')?.className).toContain('bg-panel-secondary');
    (el.querySelector('[data-filter="planned"]') as HTMLButtonElement).click();
    expect(list).toHaveBeenLastCalledWith({ suggestionState: 'planned', search: undefined });
  });

  it('the answer sends the step, the reply, the note and the release', () => {
    const answer = vi.fn(() => of(row));
    configure({ answer });
    const close = vi.fn();
    TestBed.overrideProvider(DIALOG_DATA, { useValue: { suggestion: row } });
    TestBed.overrideProvider(DialogRef, {
      useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close, closed: EMPTY },
    });
    const fixture = TestBed.createComponent(SuggestionAnswerModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as { suggestionState: string; reply: string; internalNote: string; doneIn: string; save(): void };
    modal.suggestionState = 'done';
    modal.reply = ' In 1.0.15 ';
    modal.doneIn = '1.0.15';
    modal.save();
    expect(answer).toHaveBeenCalledWith('s1', { suggestionState: 'done', reply: 'In 1.0.15', internalNote: '', doneIn: '1.0.15' });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('has its words in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const s = bundle['portal']['suggestions'];
      for (const state of ['new', 'reviewing', 'planned', 'in_progress', 'done', 'declined']) expect(s.states[state]).toBeTruthy();
      for (const kind of ['feature', 'improvement', 'problem']) expect(s.kinds[kind]).toBeTruthy();
      expect(s.title && s.answered && s.replyHint && s.internalHint).toBeTruthy();
    }
  });
});
