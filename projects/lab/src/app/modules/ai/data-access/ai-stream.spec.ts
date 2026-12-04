import { HttpClient, HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { AiStreamEvent, readAnswerLines, streamAnswer } from './ai-stream';

/** An AI answer written as it comes (2026-12-03), as the lab app reads it. */
describe('reading a streamed answer', () => {
  it('joins the pieces of complete lines, and waits for a line still arriving', () => {
    expect(readAnswerLines('{"t":"Haemo"}\n{"t":"globin"}\n{"t":"is l')).toEqual({ text: 'Haemoglobin', done: null });
  });

  it('takes the last line as the outcome', () => {
    const raw = '{"t":"OK"}\n{"done":true,"ok":true,"text":"OK","model":"m"}\n';
    expect(readAnswerLines(raw)).toEqual({ text: 'OK', done: { ok: true, text: 'OK', model: 'm' } });
  });

  function setUp() {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()] });
    return { http: TestBed.inject(HttpClient), backend: TestBed.inject(HttpTestingController) };
  }

  it('follows the download as it grows, then ends with the outcome', () => {
    const { http, backend } = setUp();
    const seen: AiStreamEvent<{ text: string }>[] = [];
    streamAnswer<{ text: string }>(http, '/api/ai/ask/stream', { prompt: 'x' }, () => of({ ok: false, reason: 'never', detail: '' })).subscribe((event) => seen.push(event));

    const request = backend.expectOne('/api/ai/ask/stream');
    expect(request.request.reportProgress).toBe(true);
    // A line still arriving shows nothing yet…
    request.event({ type: HttpEventType.DownloadProgress, loaded: 5, partialText: '{"t":"He' } as never);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 15, partialText: '{"t":"Hel"}\n{"t":"l' } as never);
    request.event({ type: HttpEventType.DownloadProgress, loaded: 20, partialText: '{"t":"Hel"}\n{"t":"lo"}\n' } as never);
    request.flush('{"t":"Hel"}\n{"t":"lo"}\n{"done":true,"ok":true,"text":"Hello"}');

    expect(seen).toEqual([
      { kind: 'text', text: 'Hel' },
      { kind: 'text', text: 'Hello' },
      { kind: 'done', outcome: { ok: true, text: 'Hello' } },
    ]);
  });

  it('asks an older server the plain way when it has no stream (404)', () => {
    const { http, backend } = setUp();
    const seen: AiStreamEvent<{ text: string }>[] = [];
    streamAnswer<{ text: string }>(http, '/api/ai/ask/stream', {}, () => of({ ok: true, text: 'Whole' })).subscribe((event) => seen.push(event));
    backend.expectOne('/api/ai/ask/stream').flush('Not found', { status: 404, statusText: 'Not Found' });
    expect(seen).toEqual([{ kind: 'done', outcome: { ok: true, text: 'Whole' } }]);
  });
});
