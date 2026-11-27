import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  effect,
  inject,
  untracked,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Btn, Option, Select } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { WhatsappApi } from '../data-access/whatsapp.api';
import {
  DELIVERY_STATUSES,
  MESSAGE_KINDS,
  TRAIL_POLL_INTERVAL_MS,
  TRAIL_POLL_LIMIT_MS,
  WhatsappMessageRow,
  isPendingDelivery,
  messagePatient,
  messageSender,
  messageVisit,
  refId,
  whatsappFailureKey,
} from '../data-access/whatsapp.models';
import { WhatsappDeliveryBadge } from '../shared/delivery-status';

/**
 * `/whatsapp/messages` — every WhatsApp send, newest first (FRONTEND.md §4,
 * `GET /whatsapp/messages`).
 *
 * A plain server list: the filters are the repository's `allowed_filter_fields`
 * (`kind`, `deliveryStatus`, `patient`, `createdAt`; `visit` has no picker here —
 * a visit's own trail is on its report), and the search box reads what the
 * server searches, the phone and the file name. `patient` and `sentBy` arrive
 * populated; `visit` does not, so a row names its visit by the file sent
 * (`V-00001.pdf`) and links to the report by id.
 *
 * ## Watching deliveries
 *
 * Receipts have no socket. While a row on screen is still on its way (`queued`
 * or `sent`), the page re-reads the list quietly every 15 s — the rows stay put,
 * only their ticks move — and gives up after five minutes of that, or when the
 * page is left. A list with nothing in flight costs nothing.
 */
@Component({
  selector: 'app-whatsapp-messages-page',
  templateUrl: './whatsapp-messages-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    LocalizedPipe,
    HasPermDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Select,
    Option,
    Btn,
    WhatsappDeliveryBadge,
  ],
  providers: [
    provideDataTable<WhatsappMessageRow>({
      fetch: (query) => inject(WhatsappApi).list(query),

      headerKeys: [
        { key: 'createdAt', labelKey: 'lis.whatsapp.log.fields.when', fixed: true },
        { key: 'patient', labelKey: 'lis.whatsapp.log.fields.patient' },
        { key: 'phone', labelKey: 'lis.whatsapp.log.fields.phone' },
        { key: 'kind', labelKey: 'lis.whatsapp.log.fields.kind', hideable: true },
        { key: 'document', labelKey: 'lis.whatsapp.log.fields.document', hideable: true },
        { key: 'deliveryStatus', labelKey: 'lis.whatsapp.log.fields.deliveryStatus' },
        { key: 'sentBy', labelKey: 'lis.whatsapp.log.fields.sentBy', hideable: true },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      search: { placeholder: 'lis.whatsapp.log.searchPlaceholder' },
      filter: { active: true, columns: ['deliveryStatus', 'kind', 'createdAt', 'patient'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.whatsapp.log.emptyTitle',
          descriptionKey: 'lis.whatsapp.log.emptyHint',
          actions: [
            {
              labelKey: 'lis.whatsapp.log.settings',
              icon: 'whatsapp',
              variant: 'edge',
              run: () => void inject(Router).navigate(['/whatsapp']),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.whatsapp.log.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class WhatsappMessagesPage {
  protected readonly PERM = PERM;
  protected readonly statuses = DELIVERY_STATUSES;
  protected readonly kinds = MESSAGE_KINDS;
  protected readonly patientOf = messagePatient;
  /** WhatsApp's refusal code in words (`whatsapp:463` → the first-message rule). */
  protected readonly failureKey = whatsappFailureKey;
  protected readonly senderOf = messageSender;

  private readonly store = injectDataTable<WhatsappMessageRow>();

  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When rows in flight were first seen on screen — for `TRAIL_POLL_LIMIT_MS`. */
  private pendingSince: number | null = null;
  private destroyed = false;

  constructor() {
    // Re-decided whenever the rows change or a fetch settles — a failed
    // refresh settles too, so one bad answer does not end the watch.
    effect(() => {
      const rows = this.store.items();
      const fetching = this.store.fetching();
      untracked(() => this.watch(rows, fetching));
    });
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.clearTimer();
    });
  }

  /** The visit a row was sent for, when it was sent for one. */
  protected visitId(row: WhatsappMessageRow): string | null {
    return refId(row.visit ?? null);
  }

  /** `V-00001.pdf`, else the visit's code if the server ever populates it. */
  protected documentOf(row: WhatsappMessageRow): string | null {
    return row.fileName?.trim() || messageVisit(row)?.code || null;
  }

  private watch(rows: readonly WhatsappMessageRow[], fetching: boolean): void {
    this.clearTimer();
    if (this.destroyed || fetching) return;
    if (!rows.some((row) => isPendingDelivery(row.deliveryStatus))) {
      this.pendingSince = null;
      return;
    }
    this.pendingSince ??= Date.now();
    if (Date.now() - this.pendingSince >= TRAIL_POLL_LIMIT_MS) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      // Quiet: the rows stay on screen while the fresh ones load.
      this.store.revalidate();
    }, TRAIL_POLL_INTERVAL_MS);
  }

  private clearTimer(): void {
    if (this.timer !== null) clearTimeout(this.timer);
    this.timer = null;
  }
}
