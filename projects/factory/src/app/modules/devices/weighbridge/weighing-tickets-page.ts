import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  OnDestroy,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { DatePipe } from '@angular/common';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { WeighingTicketsApi } from '../data-access/devices.api';
import { WeighingTicketDetailsModal } from './weighing-ticket-details-modal';
import {
  WeighingTicketRow,
  grossFor,
  tareFor,
} from '../data-access/devices.models';

/**
 * The weighing register (`/weighbridge/tickets`) — every ticket ever made.
 *
 * The gate screen is for the truck in front of you; this is for the question
 * asked a week later: what did that load weigh, and where did the number come
 * from. So the columns are the two weights, the net, and — crucially — whether
 * each weight was READ or TYPED.
 *
 * ## The manual flag is a column, not a detail
 *
 * A hand-entered weight is legitimate and it is also the one way any number at
 * all can reach a ticket. Whoever reconciles a supplier's invoice against the
 * bridge needs to see which figures the scale produced without having to open
 * each ticket, so the flag is on the row with the reason in its tooltip.
 *
 * ## Gross and tare are DERIVED from the direction, not stored
 *
 * `netWeight` is `abs(first − second)` either way round, and which of the two
 * is the loaded weight depends on whether the truck arrived full or left full.
 * Deriving it on display rather than storing a `gross`/`tare` pair means the
 * two can never disagree with the direction.
 */
@Component({
  selector: 'app-weighing-tickets-page',
  templateUrl: './weighing-tickets-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<WeighingTicketRow>({
      fetch: (query) => inject(WeighingTicketsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'vehiclePlate', labelKey: 'factory.weighbridge.fields.plate' },
        { key: 'direction', labelKey: 'factory.weighbridge.fields.direction' },
        { key: 'gross', labelKey: 'factory.weighbridge.fields.gross' },
        { key: 'tare', labelKey: 'factory.weighbridge.fields.tare' },
        { key: 'netWeight', labelKey: 'factory.weighbridge.fields.netWeight' },
        { key: 'ticketStatus', labelKey: 'factory.weighbridge.fields.status' },
        { key: 'createdAt', labelKey: 'factory.common.fields.createdAt', hideable: true },
        {
          key: 'photo',
          labelKey: 'factory.devices.vehiclePhoto',
          hideable: true,
        },
      ],
      limiter: true,
      search: { placeholder: 'factory.weighbridge.searchPlaceholder' },
      filter: { active: true, columns: ['ticketStatus', 'direction'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.weighbridge.emptyTitle',
          descriptionKey: 'factory.weighbridge.emptyHint',
        },
        filtered: {
          titleKey: 'factory.weighbridge.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class WeighingTicketsPage implements OnDestroy {
  protected readonly PERM = PERM;
  protected readonly grossFor = grossFor;
  protected readonly tareFor = tareFor;

  protected readonly statuses = signal(['open', 'closed', 'cancelled']);

  private readonly api = inject(WeighingTicketsApi);
  private readonly modalService = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Object URLs for the photographs somebody has actually asked to see.
   *
   * On demand, never with the row. The endpoint is authenticated, so a bare
   * `src` arrives with no bearer token — the picture is fetched as a blob and
   * object-URLed, the same shape the company logo uses. Doing that eagerly
   * would be twenty requests a page for pictures nobody opened.
   */
  private readonly photos = signal<Record<string, string>>({});
  protected readonly loadingPhoto = signal<string | null>(null);

  /**
   * The whole ticket, in a modal.
   *
   * The row IS the whole ticket — there is no thinner projection for a list
   * here — so it is handed over rather than re-fetched. A second read would
   * show the same thing a moment later, which is a request whose only effect
   * is to make the screen flicker.
   */
  protected openTicket(row: WeighingTicketRow): void {
    this.modalService.open(WeighingTicketDetailsModal, { data: { ticket: row } }, 'top');
  }

  protected photoFor(id: string): string | undefined {
    return this.photos()[String(id)];
  }

  protected loadPhoto(row: WeighingTicketRow): void {
    const id = String(row._id);
    if (this.photos()[id] || this.loadingPhoto()) return;

    this.loadingPhoto.set(id);
    this.api
      .image(row._id, 'first')
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (response) => {
          this.loadingPhoto.set(null);
          const blob = response.body;
          if (!blob) return;
          this.photos.update((all) => ({
            ...all,
            [id]: URL.createObjectURL(blob),
          }));
        },
        // A picture that will not load is not worth an error banner on a list:
        // the button simply stays, and pressing it again retries.
        error: () => this.loadingPhoto.set(null),
      });
  }

  /**
   * Full size, in a new tab.
   *
   * A blob URL rather than the API path, so the tab does not need the bearer
   * token the request already carried — and no lightbox to build for something
   * somebody wants to zoom into and print.
   */
  protected openPhoto(url: string): void {
    window.open(url, '_blank', 'noopener');
  }

  /**
   * Object URLs are a leak until revoked.
   *
   * Each one pins its blob in memory for the life of the document, so a gate
   * screen left open all day paging through tickets would accumulate every
   * photograph anybody glanced at.
   */
  ngOnDestroy(): void {
    for (const url of Object.values(this.photos())) URL.revokeObjectURL(url);
  }

  protected statusTone(
    status: string,
  ): 'success' | 'primary' | 'neutral' {
    if (status === 'closed') return 'success';
    if (status === 'open') return 'primary';
    return 'neutral';
  }
}
