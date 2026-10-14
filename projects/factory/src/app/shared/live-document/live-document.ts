import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Signal,
  inject,
  input,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Alert, Btn, ToastService } from '@space/ui';

import { AuthService } from '../../core/auth/auth.service';
import { CLIENT_ID } from '../../core/http/client-id';
import {
  DocumentChangedEvent,
  DocumentLiveService,
  LiveDocumentType,
} from '../../core/services/document-live.service';

/**
 * A burst of changes lands as ONE reload.
 *
 * Posting a goods receipt changes the receipt, then its movement, then its
 * order, within milliseconds — and a production run posts two movements. A page
 * reloading once per event would fire three GETs for one click.
 */
const COALESCE_MS = 300;

export interface LiveDocumentOptions {
  type: LiveDocumentType;
  /** Re-read the document. `store.reload()` on a FormStore page. */
  reload: () => void;
  /**
   * Whether the user has unsaved edits. A page with edits is NOT reloaded under
   * the user's hands — `stale` is set instead, and the banner offers the reload.
   */
  dirty?: () => boolean;
  /** The route parameter holding the id. `id` everywhere today. */
  param?: string;
}

export interface LiveDocument {
  /**
   * The change that could not be applied because the user was editing — or a
   * delete, which a reload cannot show. `null` when the page is current.
   */
  readonly stale: Signal<DocumentChangedEvent | null>;
  /** Discard local edits and show the latest. */
  refresh(): void;
  /** Keep editing; the banner goes away until the next change. */
  dismiss(): void;
}

/**
 * Keep a document page current while somebody else works on the same document.
 *
 * Called in a page's injection context — its constructor or a field — and
 * cleaned up with the page:
 *
 * ```ts
 * protected readonly live = liveDocument({
 *   type: 'erp_stock_movements',
 *   reload: () => this.store.reload(),
 *   dirty: () => this.form.dirty,
 * });
 * ```
 *
 * ## What it does with a change
 *
 * - **Caused by this tab** — ignored. The page that clicked Post already
 *   reloads itself; hearing its own echo would read the document twice and, on
 *   an edit, raise "changed while you were editing" at the person who saved.
 *   Recognised by `origin`, the tab id every request carries — NOT by user,
 *   because the same person with the document open in a second tab needs that
 *   tab to update.
 * - **The page is clean** — reloaded, and a short toast says somebody else
 *   changed it, so a page that re-renders under the user's eyes is explained.
 * - **The user has unsaved edits** — NOT reloaded. Their typing is theirs; the
 *   banner says the document moved on and lets them choose.
 * - **It was deleted** — never reloaded: the read would fail and replace the
 *   page with an error. The banner says so instead.
 *
 * ## It follows the route
 *
 * Pages navigate to themselves (a reversal links to its original), and the
 * router reuses the component, so the watch is swapped on every `paramMap`
 * change rather than taken once.
 */
export function liveDocument(options: LiveDocumentOptions): LiveDocument {
  const route = inject(ActivatedRoute);
  const documents = inject(DocumentLiveService);
  const auth = inject(AuthService);
  const toaster = inject(ToastService);
  const transloco = inject(TranslocoService);
  const destroyRef = inject(DestroyRef);

  const stale = signal<DocumentChangedEvent | null>(null);
  let release: (() => void) | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: DocumentChangedEvent | null = null;

  const flush = () => {
    timer = null;
    const event = pending;
    pending = null;
    if (!event) return;

    // Re-checked at flush time: the user may have started typing during the
    // coalescing window, and their edits still win.
    if (options.dirty?.()) {
      stale.set(event);
      return;
    }

    options.reload();

    const me = auth.user()?._id;
    if (event.by && me && String(event.by) !== String(me)) {
      toaster.show({
        icon: 'reload',
        type: 'success',
        message: transloco.translate('factory.liveDocument.changedElsewhere'),
      });
    }
  };

  const receive = (event: DocumentChangedEvent) => {
    if (event.origin && event.origin === CLIENT_ID) return;

    if (event.action === 'deleted') {
      stale.set(event);
      return;
    }
    if (options.dirty?.()) {
      stale.set(event);
      return;
    }

    pending = event;
    if (!timer) timer = setTimeout(flush, COALESCE_MS);
  };

  const stop = () => {
    release?.();
    release = null;
    if (timer) clearTimeout(timer);
    timer = null;
    pending = null;
  };

  route.paramMap.pipe(takeUntilDestroyed(destroyRef)).subscribe((params) => {
    stop();
    stale.set(null);
    const id = params.get(options.param ?? 'id');
    if (id) release = documents.watch(options.type, id, receive);
  });

  destroyRef.onDestroy(stop);

  return {
    stale: stale.asReadonly(),
    refresh: () => {
      stale.set(null);
      options.reload();
    },
    dismiss: () => stale.set(null),
  };
}

/**
 * The banner a document page shows when it could not update itself.
 *
 * `<app-live-document-banner [live]="live" />` near the top of the page. It
 * renders nothing while the page is current.
 */
@Component({
  selector: 'app-live-document-banner',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Alert, Btn],
  template: `
    <ng-container *transloco="let t">
      @if (live().stale(); as change) {
        <sa-alert color="warning" class="block">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <span>
              {{
                change.action === 'deleted'
                  ? t('factory.liveDocument.deletedElsewhere')
                  : t('factory.liveDocument.changedWhileEditing')
              }}
            </span>
            <span class="flex gap-2">
              @if (change.action !== 'deleted') {
                <sa-btn (clicked)="live().dismiss()">
                  {{ t('factory.liveDocument.keepEditing') }}
                </sa-btn>
                <sa-btn variant="primary" icon="reload" (clicked)="live().refresh()">
                  {{ t('factory.liveDocument.showLatest') }}
                </sa-btn>
              }
            </span>
          </div>
        </sa-alert>
      }
    </ng-container>
  `,
})
export class LiveDocumentBanner {
  readonly live = input.required<LiveDocument>();
}
