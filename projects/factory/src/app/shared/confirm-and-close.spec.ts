import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ConfirmModal } from '@space/ui-modal';
import { EMPTY, Subject, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

/** Waits out `closeWithMotion`'s exit animation before CDK is told to close. */
const settle = () => new Promise((done) => setTimeout(done, 600));

import { provideSpaceUiTesting } from '@space/ui/testing';

/**
 * Three reports, one root each, all of them silent.
 *
 * 1. Some modals never closed after a save and left the list stale. The wiring
 *    — `saved$.subscribe(() => dialogRef.close())` — was copied into each modal
 *    by hand, and TWENTY-EIGHT of the sixty-one forgot it. `FormStore` now
 *    closes the dialog it is inside, so there is nothing left to forget.
 *
 * 2. A confirm had no loading state unless the caller handed its work over via
 *    `action`, and 110 of the 118 call sites did not. The dialog vanished before
 *    the request left, and a slow save looked like a click that did nothing.
 *
 * 3. A refusal reached the user only as a toast in the corner, over a dialog
 *    that looked untouched — and on a row action the toast is the ONLY report,
 *    because there is no form to put the error on.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function openConfirm(data: Record<string, unknown>) {
  const closed = vi.fn();

  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      { provide: DIALOG_DATA, useValue: { color: 'error', titleKey: 't', messageKey: 'm', ...data } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: closed,
          closed: EMPTY,
          // `closeWithMotion` fades CDK's own backdrop out through this rather
          // than climbing the DOM, so the stub has to carry one.
          overlayRef: { backdropElement: null },
        },
      },
    ] as any[],
  });

  const fixture = TestBed.createComponent(ConfirmModal);
  fixture.detectChanges();
  return { fixture, closed, instance: fixture.componentInstance as any };
}

describe('a confirm that gates real work', () => {
  it('spins while the work is in flight, and closes only when it settles', async () => {
    const gate = new Subject<void>();
    const { fixture, closed, instance } = openConfirm({ action: () => gate });

    const spinning = instance.choose(true);
    await Promise.resolve();
    fixture.detectChanges();

    expect(instance.running()).toBe(true);
    expect(closed).not.toHaveBeenCalled();

    gate.next();
    gate.complete();
    await spinning;
    // The close is animated: CDK is told only after the card has played out.
    await settle();

    expect(closed).toHaveBeenCalled();
  });

  /** The report the user asked for: the reason, where the decision was made. */
  it('stays open and shows the refusal in place', async () => {
    const { fixture, closed, instance } = openConfirm({
      action: () => throwError(() => new Error('لا يمكن حذف حساب له حركات')),
    });

    await instance.choose(true);
    fixture.detectChanges();

    expect(closed).not.toHaveBeenCalled();
    expect(instance.running()).toBe(false);
    // Verbatim: the server already translated it into the request's language.
    expect(fixture.nativeElement.textContent).toContain('لا يمكن حذف حساب له حركات');
  });

  it('clears a previous refusal when the retry starts', async () => {
    let fail = true;
    const { fixture, instance } = openConfirm({
      action: () => (fail ? throwError(() => new Error('refused')) : of(null)),
    });

    await instance.choose(true);
    expect(instance.failure()).toBe('refused');

    fail = false;
    await instance.choose(true);
    fixture.detectChanges();

    expect(instance.failure()).toBeNull();
  });

  /** A confirm that gates nothing — a navigation — still just closes. */
  it('closes straight away when there is no work to wait for', async () => {
    const { closed, instance } = openConfirm({});

    await instance.choose(true);
    await settle();

    expect(closed).toHaveBeenCalled();
    // Nothing was awaited, so nothing ever spun.
    expect(instance.running()).toBe(false);
  });
});

/**
 * The scan, in the manner of `app.config.spec.ts`.
 *
 * `FormStore` closing its own dialog is what makes the modals right, and it is
 * invisible from any one of them — so what is guarded here is the OTHER half:
 * no confirm may run its work after `ask()` has already resolved, because that
 * is the shape with no spinner and nowhere to put a refusal.
 */
describe('no confirm runs its work after the dialog has closed', () => {
  const SOURCES = import.meta.glob('../modules/**/*.ts', {
    query: '?raw',
    import: 'default',
    eager: true,
  }) as Record<string, string>;

  it('finds the sources at all', () => {
    expect(Object.keys(SOURCES).length).toBeGreaterThan(50);
  });

  /**
   * `.then((ok) => { if (!ok) return; …subscribe(…) })` is the banned shape.
   * A `.then` that only navigates, or that reads a flag, is fine — there is
   * nothing to wait on. So the rule is the SUBSCRIBE inside the callback.
   */
  /**
   * The callback is brace-matched, not sampled over a fixed window.
   *
   * A window wide enough to hold the gated work also reaches into the NEXT
   * method, and every page here has one right below with a `subscribe` in it —
   * so a fixed span reports files that are already correct, and a guard that
   * cries wolf is one somebody deletes.
   */
  function callbackBody(source: string, from: number): string {
    const open = source.indexOf('{', from);
    if (open < 0) return '';

    let depth = 0;
    for (let i = open; i < source.length; i++) {
      if (source[i] === '{') depth++;
      else if (source[i] === '}' && --depth === 0) return source.slice(open, i);
    }
    return source.slice(open);
  }

  it('never subscribes inside a confirm callback', () => {
    const offenders: string[] = [];

    for (const [path, source] of Object.entries(SOURCES)) {
      for (const match of source.matchAll(/\.then\(\((?:ok|done)\)\s*=>/g)) {
        const body = callbackBody(source, match.index ?? 0);
        if (!body.includes('.subscribe(')) continue;
        const line = source.slice(0, match.index).split('\n').length;
        offenders.push(`${path}:${line}`);
      }
    }

    expect(offenders).toEqual([]);
  });
});
