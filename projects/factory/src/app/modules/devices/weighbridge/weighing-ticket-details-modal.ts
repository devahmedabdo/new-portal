import { DIALOG_DATA } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Badge, Btn, Icon, Loading, TooltipDirective } from '@space/ui';

import { WeighingTicketsApi } from '../data-access/devices.api';
import {
  WeighingCapture,
  WeighingTicketRow,
  formatMinutes,
  grossFor,
  minutesSince,
  tareFor,
} from '../data-access/devices.models';

interface TicketModalData {
  /** The row the list already has, so the modal opens with content. */
  ticket?: WeighingTicketRow;
  /** Or just an id, when it is opened from somewhere that holds one. */
  value?: string;
}

/**
 * One weighing ticket, whole — the two weighings and the evidence behind them.
 *
 * ## A modal rather than a page, because it answers a question mid-task
 *
 * "What did that load weigh, and which truck was it" is asked while somebody is
 * looking at a list — reconciling a supplier's invoice, or checking the gate
 * board. A route would lose their filters and their scroll position to answer
 * it, and they would come straight back.
 *
 * ## It opens with the row the list already has
 *
 * `ticket` is passed in rather than fetched, so the modal has content in the
 * frame it opens in. The list's row IS the whole ticket — there is no thinner
 * projection for a list here — so a second read would show the same thing a
 * moment later, which is a request to make a screen flicker.
 *
 * ## Gross and tare are DERIVED, not stored
 *
 * `netWeight` is `abs(first − second)` either way round; which of the two is the
 * loaded weight depends on whether the truck arrived full or left full. Showing
 * them by direction rather than storing a pair means the labels can never
 * disagree with the ticket.
 *
 * ## The photographs are fetched on DEMAND
 *
 * The endpoint is authenticated, so a bare `src` arrives with no bearer token —
 * each is fetched as a blob and object-URLed, and revoked on close. Most
 * weighings have no photograph at all, and that is not a failure: it means no
 * camera was paired, none was bought, or one was unplugged.
 */
@Component({
  selector: 'app-weighing-ticket-details-modal',
  templateUrl: './weighing-ticket-details-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    RouterLink,
    ModalShell,
    Badge,
    Btn,
    Icon,
    Loading,
    TooltipDirective,
  ],
})
export class WeighingTicketDetailsModal implements OnDestroy {
  private readonly data = inject<TicketModalData>(DIALOG_DATA);
  private readonly api = inject(WeighingTicketsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly formatMinutes = formatMinutes;
  protected readonly minutesSince = minutesSince;

  protected readonly ticket = signal<WeighingTicketRow | null>(
    this.data.ticket ?? null,
  );
  protected readonly loading = signal(false);

  /** Which weighing is the LOAD, and which is the empty truck. */
  protected readonly gross = computed<WeighingCapture | undefined>(() => {
    const row = this.ticket();
    return row ? grossFor(row) : undefined;
  });

  protected readonly tare = computed<WeighingCapture | undefined>(() => {
    const row = this.ticket();
    return row ? tareFor(row) : undefined;
  });

  /**
   * How long the truck was on site, or has been.
   *
   * Null while it is still here and has no second weight — the figure is then
   * "so far", which the template says rather than presenting it as a duration
   * that has finished.
   */
  protected readonly onSiteFor = computed<number | null>(() => {
    const row = this.ticket();
    if (!row?.firstWeight?.at) return null;

    const from = new Date(row.firstWeight.at).getTime();
    const to = row.secondWeight?.at
      ? new Date(row.secondWeight.at).getTime()
      : Date.now();

    return Math.max(0, Math.round((to - from) / 60000));
  });

  private readonly photos = signal<Record<string, string>>({});
  protected readonly loadingPhoto = signal<string | null>(null);

  constructor() {
    // Opened with only an id — from a notification, or a deep link later.
    if (!this.ticket() && this.data.value) this.load(this.data.value);
  }

  private load(id: string): void {
    this.loading.set(true);
    this.api
      .get(id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.ticket.set(row);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  protected photoFor(which: 'first' | 'second'): string | undefined {
    return this.photos()[which];
  }

  protected hasPhoto(which: 'first' | 'second'): boolean {
    const row = this.ticket();
    const capture = which === 'first' ? row?.firstWeight : row?.secondWeight;
    return !!capture?.imageKey;
  }

  protected loadPhoto(which: 'first' | 'second'): void {
    const row = this.ticket();
    if (!row || this.photos()[which] || this.loadingPhoto()) return;

    this.loadingPhoto.set(which);
    this.api
      .image(row._id, which)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.loadingPhoto.set(null);
          const blob = response.body;
          if (!blob) return;
          this.photos.update((all) => ({
            ...all,
            [which]: URL.createObjectURL(blob),
          }));
        },
        // Not an error banner: the button stays, and pressing it retries.
        error: () => this.loadingPhoto.set(null),
      });
  }

  /** Full size in a new tab — a blob URL, so it needs no bearer token. */
  protected openPhoto(url: string): void {
    window.open(url, '_blank', 'noopener');
  }

  protected statusTone(status: string | undefined): 'success' | 'primary' | 'neutral' {
    if (status === 'closed') return 'success';
    if (status === 'open') return 'primary';
    return 'neutral';
  }

  /**
   * Object URLs pin their blob for the life of the document.
   *
   * A gate operator opening twenty tickets in a shift would otherwise hold
   * twenty photographs in memory until the tab is closed.
   */
  ngOnDestroy(): void {
    for (const url of Object.values(this.photos())) URL.revokeObjectURL(url);
  }
}
