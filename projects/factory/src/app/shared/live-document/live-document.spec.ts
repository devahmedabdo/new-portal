import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, ParamMap } from '@angular/router';
import { TranslocoService } from '@jsverse/transloco';
import { ToastService } from '@space/ui';
import { BehaviorSubject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../core/auth/auth.service';
import { CLIENT_ID } from '../../core/http/client-id';
import {
  DocumentChangedEvent,
  DocumentLiveService,
} from '../../core/services/document-live.service';
import { LiveDocument, liveDocument } from './live-document';

/**
 * What a document page does when the document changes under it.
 *
 * The four answers are the whole feature, and each one is a way to get it
 * wrong that looks fine in a demo:
 *
 *  - reloading on its OWN echo reads the document twice after every click, and
 *    tells the person who just saved that someone else changed it;
 *  - reloading over unsaved edits throws the user's typing away;
 *  - reloading after a delete replaces the page with a load error;
 *  - reloading once per internal write fires three GETs for one post.
 */

interface Watch {
  type: string;
  id: string;
  handler: (event: DocumentChangedEvent) => void;
  released: boolean;
}

function setup(options: { dirty?: boolean } = {}) {
  const watches: Watch[] = [];
  const params = new BehaviorSubject<ParamMap>(convertToParamMap({ id: 'aaaaaaaaaaaaaaaaaaaaaaaa' }));
  const reload = vi.fn();
  const toast = vi.fn();
  let dirty = options.dirty ?? false;

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ActivatedRoute, useValue: { paramMap: params.asObservable() } },
      {
        provide: DocumentLiveService,
        useValue: {
          watch: (type: string, id: string, handler: Watch['handler']) => {
            const watch: Watch = { type, id, handler, released: false };
            watches.push(watch);
            return () => (watch.released = true);
          },
        },
      },
      { provide: AuthService, useValue: { user: () => ({ _id: 'me' }) } },
      { provide: ToastService, useValue: { show: toast } },
      { provide: TranslocoService, useValue: { translate: (key: string) => key } },
    ],
  });

  const live: LiveDocument = TestBed.runInInjectionContext(() =>
    liveDocument({ type: 'erp_stock_movements', reload, dirty: () => dirty }),
  );

  const current = () => watches.at(-1)!;
  const change = (extra: Partial<DocumentChangedEvent> = {}): DocumentChangedEvent => ({
    type: 'erp_stock_movements',
    id: current().id,
    action: 'changed',
    by: 'someone-else',
    origin: 'another-tab',
    at: new Date().toISOString(),
    ...extra,
  });

  return {
    live,
    watches,
    params,
    reload,
    toast,
    current,
    change,
    setDirty: (value: boolean) => (dirty = value),
  };
}

describe('liveDocument', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('watches the document the route names, and swaps the watch when the route changes', () => {
    const { watches, params } = setup();

    expect(watches).toHaveLength(1);
    expect(watches[0]).toMatchObject({ type: 'erp_stock_movements', id: 'aaaaaaaaaaaaaaaaaaaaaaaa' });

    // A reversal links to its original; the router reuses the component.
    params.next(convertToParamMap({ id: 'bbbbbbbbbbbbbbbbbbbbbbbb' }));

    expect(watches[0].released).toBe(true);
    expect(watches[1]).toMatchObject({ id: 'bbbbbbbbbbbbbbbbbbbbbbbb', released: false });
  });

  it('ignores its own tab’s echo — that page already reloads for its own click', () => {
    const { current, change, reload, toast, live } = setup();

    current().handler(change({ origin: CLIENT_ID, by: 'me' }));
    vi.advanceTimersByTime(1000);

    expect(reload).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalled();
    expect(live.stale()).toBeNull();
  });

  it('reloads a clean page ONCE for a burst of changes, and says somebody else made them', () => {
    const { current, change, reload, toast } = setup();

    current().handler(change());
    current().handler(change({ status: 'posted' }));
    current().handler(change());
    expect(reload).not.toHaveBeenCalled();

    vi.advanceTimersByTime(300);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(toast).toHaveBeenCalledTimes(1);
  });

  it('reloads quietly when the change came from the same user in another tab', () => {
    const { current, change, reload, toast } = setup();

    current().handler(change({ by: 'me', origin: 'my-other-tab' }));
    vi.advanceTimersByTime(300);

    expect(reload).toHaveBeenCalledTimes(1);
    expect(toast).not.toHaveBeenCalled();
  });

  it('never reloads over unsaved edits — it raises the banner, and the user chooses', () => {
    const { current, change, reload, live } = setup({ dirty: true });

    current().handler(change());
    vi.advanceTimersByTime(1000);

    expect(reload).not.toHaveBeenCalled();
    expect(live.stale()?.action).toBe('changed');

    live.refresh();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(live.stale()).toBeNull();
  });

  it('holds back a reload if the user starts typing during the coalescing window', () => {
    const { current, change, reload, live, setDirty } = setup();

    current().handler(change());
    setDirty(true);
    vi.advanceTimersByTime(300);

    expect(reload).not.toHaveBeenCalled();
    expect(live.stale()).not.toBeNull();
  });

  it('never reloads into a deleted document — it says what happened', () => {
    const { current, change, reload, live } = setup();

    current().handler(change({ action: 'deleted' }));
    vi.advanceTimersByTime(1000);

    expect(reload).not.toHaveBeenCalled();
    expect(live.stale()?.action).toBe('deleted');
  });

  it('lets the user dismiss the banner and keep editing', () => {
    const { current, change, reload, live } = setup({ dirty: true });

    current().handler(change());
    live.dismiss();

    expect(live.stale()).toBeNull();
    expect(reload).not.toHaveBeenCalled();
  });
});
