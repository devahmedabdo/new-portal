import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, Observable, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { AiApi } from '../../ai/data-access/ai.api';
import { AiExplainModal } from './ai-explain-modal';
import { aiTextBlocks } from './ai-text';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** An outcome as the stream ends with it. */
const done = (outcome: unknown) => of({ kind: 'done', outcome });

function render(answer: Observable<unknown>, canSetUp = true) {
  const explainVisit = vi.fn(() => answer);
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
      { provide: DIALOG_DATA, useValue: { visitId: 'v1', code: 'V-00042' } },
      {
        provide: DialogRef,
        useValue: { disableClose: false, backdropClick: new Subject<MouseEvent>(), keydownEvents: new Subject<KeyboardEvent>(), close: vi.fn(), closed: EMPTY },
      },
      { provide: AiApi, useValue: { explainVisitStream: explainVisit } },
      { provide: PermissionsService, useValue: { has: () => canSetUp, hasAny: () => canSetUp } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(AiExplainModal);
  fixture.detectChanges();
  return { fixture, host: fixture.nativeElement as HTMLElement, explainVisit };
}

/** «Explain with AI» on a visit (2026-12-03). */
describe('a visit’s results explained by AI', () => {
  it('asks as it opens, and draws the answer as headings, bullets and bold — never as HTML', () => {
    const text = '## Summary\nHaemoglobin is **low**.\n- HbA1c 7.2 % is high\n<img src=x onerror=alert(1)>';
    const { host, explainVisit } = render(done({ ok: true, text, provider: 'groq', model: 'llama', connection: { _id: 'c1', name: 'Groq' } }));

    expect(explainVisit).toHaveBeenCalledWith('v1');
    const answer = host.querySelector('[data-ai-explain-answer]')!;
    expect(answer.querySelector('h3')?.textContent?.trim()).toBe('Summary');
    expect(answer.querySelector('.font-semibold')?.textContent).toBe('low');
    expect(answer.textContent).toContain('HbA1c 7.2 % is high');
    expect(answer.querySelector('img')).toBeNull(); // the provider's text stays text
    expect(host.querySelector('[data-ai-explain-meta]')?.textContent).toContain('llama');
    expect(host.querySelector('[data-ai-explain-copy]')).not.toBeNull();
  });

  it('says when nothing is entered yet, and offers the AI page when there is no connection', () => {
    const empty = render(done({ ok: false, reason: 'no-results', detail: '' }));
    expect(empty.host.querySelector('[data-ai-explain-failed]')?.textContent).toContain('lis.visits.aiExplain.noResults');

    const none = render(done({ ok: false, reason: 'no-connection', detail: '' }));
    expect(none.host.querySelector('[data-ai-explain-failed]')?.textContent).toContain('lis.ai.reasons.no-connection');
    expect(none.host.querySelector('a[href="/ai"]')).not.toBeNull();
    expect(none.host.querySelector('[data-ai-explain-copy]')).toBeNull();
  });

  it('shows the words as they are written, with no copy until the answer is finished (2026-12-03)', () => {
    const stream = new Subject<unknown>();
    const { host, fixture } = render(stream);
    stream.next({ kind: 'text', text: '## Summary\nHaemoglobin' });
    fixture.detectChanges();
    expect(host.querySelector('[data-ai-explain-answer]')?.textContent).toContain('Haemoglobin');
    expect(host.querySelector('[data-ai-explain-writing]')).not.toBeNull();
    expect(host.querySelector('[data-ai-explain-copy]')).toBeNull();

    stream.next({ kind: 'done', outcome: { ok: true, text: '## Summary\nHaemoglobin is low.', provider: 'groq', model: 'llama', connection: { _id: 'c1', name: 'Groq' } } });
    fixture.detectChanges();
    expect(host.querySelector('[data-ai-explain-answer]')?.textContent).toContain('Haemoglobin is low.');
    expect(host.querySelector('[data-ai-explain-writing]')).toBeNull();
    expect(host.querySelector('[data-ai-explain-copy]')).not.toBeNull();
  });

  it('asks again on «again»', () => {
    const { host, explainVisit, fixture } = render(done({ ok: false, reason: 'rate-limited', detail: '' }));
    (host.querySelector('[data-ai-explain-again] button') as HTMLButtonElement | null)?.click();
    (fixture.componentInstance as unknown as { ask(): void }).ask();
    expect(explainVisit.mock.calls.length).toBeGreaterThanOrEqual(2);
  });
});

describe('an AI answer’s text', () => {
  it('reads the little Markdown a model writes', () => {
    expect(aiTextBlocks('# Title\n\n1. first\n* second\n---\nplain **bold** end')).toEqual([
      { kind: 'heading', parts: [{ text: 'Title', bold: false }] },
      { kind: 'bullet', parts: [{ text: 'first', bold: false }] },
      { kind: 'bullet', parts: [{ text: 'second', bold: false }] },
      { kind: 'paragraph', parts: [{ text: 'plain ', bold: false }, { text: 'bold', bold: true }, { text: ' end', bold: false }] },
    ]);
  });

  it('keeps an unpaired marker out of the text rather than bolding half a line', () => {
    expect(aiTextBlocks('a **b c')).toEqual([{ kind: 'paragraph', parts: [{ text: 'a b c', bold: false }] }]);
  });
});
