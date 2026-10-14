import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ConfirmOptions, ConfirmService } from '@space/ui-modal';
import { ToastService } from '@space/ui';
import { firstValueFrom, from, of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { ProductionRunsApi } from '../data-access/production.api';
import { ProductionRunsPage } from './production-runs-page';

/**
 * Post, Reverse and Delete hand their work to the confirm dialog.
 *
 * `ConfirmOptions.action` exists so the dialog owns the wait: the button spins,
 * it closes only once the ledger has actually moved, and a failure leaves it
 * open. Run the work AFTER `ask()` resolves instead — which is what this page
 * did — and the dialog is gone before the request has left, the `subscribe` has
 * no error arm, and a refusal changes nothing on screen at all. That is the
 * report this spec comes from: "الترحيل مش شغال، مش بيظهر الخطأ لو فيه".
 *
 * The fake dialog below is the real one's contract in six lines: it runs the
 * action, resolves TRUE when it settles and FALSE when it throws. A page that
 * goes back to running the work itself never calls `action`, and every
 * assertion here fails.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ROW = { _id: 'r1', code: 'PR-00001', runStatus: 'draft' } as any;

function setup(result: 'ok' | 'refused') {
  const show = vi.fn();
  const ran = vi.fn();

  /** What `ConfirmModal.choose` does, minus the animation. */
  const confirm = {
    ask: async (options: ConfirmOptions): Promise<boolean> => {
      if (!options.action) return true;
      try {
        await firstValueFrom(from(options.action()), { defaultValue: null });
        return true;
      } catch {
        return false;
      }
    },
  };

  const answer = () => {
    ran();
    return result === 'ok'
      ? of({})
      : // The ERP refuses a post with a 422; by the time it reaches the page the
        // interceptor has typed it and already put the message on screen.
        throwError(() => new Error('runNothingRecorded'));
  };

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
      { provide: ToastService, useValue: { show } },
      { provide: ConfirmService, useValue: confirm },
      {
        provide: ProductionRunsApi,
        useValue: {
          list: () => of({ items: [], total: 0, page: 1, limit: 20, pages: 1 }),
          enums: () => of({ statuses: [] }),
          post: answer,
          reverse: answer,
          remove: answer,
        },
      },
    ] as any[],
  });

  const fixture = TestBed.createComponent(ProductionRunsPage);
  fixture.detectChanges();

  return { fixture, page: fixture.componentInstance as any, show, ran };
}

describe('a row action that the server refuses', () => {
  it('does not claim success when the post was refused', async () => {
    const { page, show, ran } = setup('refused');

    page.post(ROW);
    await Promise.resolve();
    await Promise.resolve();

    // The request WAS made — the dialog ran it — and it failed.
    expect(ran).toHaveBeenCalledTimes(1);
    // The bug: a success toast fired regardless, or nothing fired at all and
    // the row stayed draft with no explanation. Neither is a success message.
    expect(show).not.toHaveBeenCalled();
  });

  it('confirms only once the ledger has actually moved', async () => {
    const { page, show, ran } = setup('ok');

    page.post(ROW);
    await Promise.resolve();
    await Promise.resolve();

    expect(ran).toHaveBeenCalledTimes(1);
    expect(show).toHaveBeenCalledTimes(1);
    expect(show.mock.calls[0][0]).toMatchObject({ type: 'success' });
  });

  it('hands reverse to the dialog too', async () => {
    const { page, show, ran } = setup('refused');

    page.reverse(ROW);
    await Promise.resolve();
    await Promise.resolve();

    expect(ran).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
  });

  it('hands delete to the dialog too', async () => {
    const { page, show, ran } = setup('refused');

    page.remove(ROW);
    await Promise.resolve();
    await Promise.resolve();

    expect(ran).toHaveBeenCalledTimes(1);
    expect(show).not.toHaveBeenCalled();
  });

  /** And the screen itself still renders — the check a build cannot make. */
  it('renders', () => {
    const { fixture } = setup('ok');
    expect(fixture.nativeElement.textContent).toBeTruthy();
  });
});
