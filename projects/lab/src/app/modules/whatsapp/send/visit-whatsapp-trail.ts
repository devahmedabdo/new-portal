import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
} from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { Btn, Icon } from '@space/ui';
import { Subscription } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { WhatsappApi } from '../data-access/whatsapp.api';
import {
  TRAIL_POLL_INTERVAL_MS,
  TRAIL_POLL_LIMIT_MS,
  WhatsappMessageRow,
  canResend,
  isPendingDelivery,
  whatsappFailureKey,
} from '../data-access/whatsapp.models';
import { WhatsappDeliveryBadge } from '../shared/delivery-status';
import { refusalMessage } from './whatsapp-send.helpers';

/**
 * Did it arrive? Every WhatsApp send for one visit, newest first
 * (`GET /whatsapp/visits/:visitId/messages`, FRONTEND.md §4).
 *
 *   <app-whatsapp-visit-trail [visitId]="id" [resendable]="canSend()" (resend)="sendAgain($event)" />
 *
 * There is no socket for receipts, so it re-reads: when it opens (and when the
 * visit changes), when the page calls `refresh()` after a send, and every 15 s
 * while any row is still `queued` / `sent` — giving up 5 minutes after the last
 * (re)start, and for good when it is destroyed.
 *
 * A failed row shows why and, where the user may send, **Send again** — which
 * the page answers by reopening the send dialog, forced, to that number. Draws
 * nothing while the visit has never been sent.
 */
@Component({
  selector: 'app-whatsapp-visit-trail',
  templateUrl: './visit-whatsapp-trail.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Btn, Icon, WhatsappDeliveryBadge],
})
export class VisitWhatsappTrail {
  readonly visitId = input<ObjectId | null | undefined>(null);
  /** Offer **Send again** on failed rows — the page's `whatsapp:create` and plan check. */
  readonly resendable = input(false);
  /** **Send again** on a failed row: the page reopens the dialog, forced, to `row.phone`. */
  readonly resend = output<WhatsappMessageRow>();

  private readonly api = inject(WhatsappApi);
  private readonly transloco = inject(TranslocoService);

  protected readonly canResend = canResend;
  /** WhatsApp's refusal code in words. */
  protected readonly failureKey = whatsappFailureKey;

  protected readonly rows = signal<WhatsappMessageRow[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly visible = computed(() => this.rows().length > 0 || this.error() !== null);

  private request: Subscription | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the current round of polling began — it stops `TRAIL_POLL_LIMIT_MS` later. */
  private pollingSince = 0;
  private destroyed = false;

  constructor() {
    effect(() => {
      const id = this.visitId();
      untracked(() => {
        this.rows.set([]);
        this.error.set(null);
        if (id) this.refresh();
        else this.stop();
      });
    });

    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.stop();
    });
  }

  /** Re-read now, and poll again from here while anything is on its way. */
  refresh(): void {
    this.pollingSince = Date.now();
    this.fetch();
  }

  private fetch(): void {
    const id = this.visitId();
    if (!id || this.destroyed) return;
    this.stop();
    this.loading.set(true);
    this.request = this.api.visitMessages(id).subscribe({
      next: (rows) => {
        this.rows.set(Array.isArray(rows) ? rows : []);
        this.error.set(null);
        this.loading.set(false);
        this.schedule();
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(refusalMessage(error, this.transloco.translate('common.loadError')));
        // A blip mid-delivery should not end the watch: try again on the next beat.
        this.schedule();
      },
    });
  }

  private schedule(): void {
    if (this.destroyed || this.timer) return;
    if (!this.rows().some((row) => isPendingDelivery(row.deliveryStatus))) return;
    if (Date.now() - this.pollingSince >= TRAIL_POLL_LIMIT_MS) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      this.fetch();
    }, TRAIL_POLL_INTERVAL_MS);
  }

  private stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.request?.unsubscribe();
    this.request = null;
  }
}
