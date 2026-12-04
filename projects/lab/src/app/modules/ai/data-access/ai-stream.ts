import { HttpClient, HttpErrorResponse, HttpEventType } from '@angular/common/http';
import { Observable, catchError, defer, filter, map, throwError } from 'rxjs';

import type { AiOutcome } from './ai.api';

/**
 * An AI answer as the screen follows it (the owner, 2026-12-03: «يكتب بدل ما
 * استني كل الرساله»): the text written SO FAR, again and again as it grows, then
 * the outcome once — the very body the plain route answers.
 */
export type AiStreamEvent<T> = { kind: 'text'; text: string } | { kind: 'done'; outcome: AiOutcome<T> };

/**
 * What arrived so far of a streamed answer — newline-delimited JSON, `{"t": piece}`
 * lines then one `{"done": true, …}` (the lab API's `ai/ai-stream.ts`). Only
 * complete lines count: the last may still be arriving.
 */
export function readAnswerLines<T>(raw: string): { text: string; done: AiOutcome<T> | null } {
  let text = '';
  let done: AiOutcome<T> | null = null;
  const end = raw.lastIndexOf('\n');
  for (const line of (end < 0 ? '' : raw.slice(0, end)).split('\n')) {
    if (!line.trim()) continue;
    let value: any;
    try {
      value = JSON.parse(line);
    } catch {
      continue;
    }
    if (typeof value?.t === 'string') text += value.t;
    else if (value?.done) {
      const { done: _done, ...outcome } = value;
      done = outcome as AiOutcome<T>;
    }
  }
  return { text, done };
}

/**
 * POSTs to a streaming route and follows the answer as it is written. The
 * request goes through HttpClient — so the token, its refresh and the language
 * go with it as with every call — read as text with download progress.
 *
 * `fallback` is the plain route's call: a server from before streaming (an
 * offline laboratory not yet updated) answers the stream's address 404, and is
 * then asked the old way — the answer arrives whole, as it always did.
 */
export function streamAnswer<T>(
  http: HttpClient,
  url: string,
  body: unknown,
  fallback: () => Observable<AiOutcome<T>>,
): Observable<AiStreamEvent<T>> {
  return defer(() => {
    let shown = '';
    let finished = false;
    return http.post(url, body, { observe: 'events', reportProgress: true, responseType: 'text' }).pipe(
      map((event): AiStreamEvent<T> | null => {
        if (finished) return null;
        const raw =
          event.type === HttpEventType.DownloadProgress
            ? (event.partialText ?? '')
            : event.type === HttpEventType.Response
              ? `${event.body ?? ''}\n`
              : null;
        if (raw === null) return null;
        const { text, done } = readAnswerLines<T>(raw);
        if (done) {
          finished = true;
          return { kind: 'done', outcome: done };
        }
        if (event.type === HttpEventType.Response) {
          // Ended with no closing line: what was written is all there is.
          finished = true;
          return { kind: 'done', outcome: { ok: false, reason: 'bad-response', detail: '' } };
        }
        if (text === shown) return null;
        shown = text;
        return { kind: 'text', text };
      }),
      filter((event): event is AiStreamEvent<T> => event !== null),
      catchError((error: unknown) =>
        error instanceof HttpErrorResponse && error.status === 404
          ? fallback().pipe(map((outcome): AiStreamEvent<T> => ({ kind: 'done', outcome })))
          : throwError(() => error),
      ),
    );
  });
}

