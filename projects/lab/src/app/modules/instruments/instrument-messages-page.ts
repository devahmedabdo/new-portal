import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { ModalService, provideModal } from '@space/ui-modal';
import { catchError, map, of } from 'rxjs';

import { InstrumentMessagesApi, InstrumentsApi } from './data-access/instruments.api';
import { InstrumentMessageRow, MESSAGE_STATUSES, statusColor } from './data-access/instruments.models';
import { InstrumentMessageModal } from './instrument-message-modal';

/** Which list the page shows — the inbox, or everything. Read by the table's fetch. */
@Injectable()
class MessagesView {
  readonly inbox = signal(true);
}

/**
 * `/instrument-messages` — everything the analysers sent, and the inbox of what
 * needs a person: a barcode no visit has, codes nobody mapped, a value outside
 * the entry limits, a re-run after sign-off. It opens on the inbox; the log is
 * one switch away.
 */
@Component({
  selector: 'app-instrument-messages-page',
  templateUrl: './instrument-messages-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, RouterLink, Toolbar, DataTable, FilterMenu, FilterField, FilterColumn, Select, Option, Btn, Badge],
  providers: [
    ...provideModal(),
    MessagesView,
    provideDataTable<InstrumentMessageRow>({
      fetch: (query) => {
        const api = inject(InstrumentMessagesApi);
        return inject(MessagesView).inbox() ? api.inbox(query) : api.list(query);
      },
      headerKeys: [
        { key: 'receivedAt', labelKey: 'lis.instruments.message.received', fixed: true },
        { key: 'instrument', labelKey: 'lis.instruments.message.instrument' },
        { key: 'sampleId', labelKey: 'lis.instruments.message.sample' },
        { key: 'visitCode', labelKey: 'lis.instruments.message.visit' },
        { key: 'status', labelKey: 'lis.instruments.message.status' },
        { key: 'summary', labelKey: 'lis.instruments.message.summary', hideable: true },
      ],
      limiter: true,
      search: { placeholder: 'lis.instruments.message.searchPlaceholder' },
      emptyState: {
        empty: { illustration: 'box', titleKey: 'lis.instruments.message.emptyTitle', descriptionKey: 'lis.instruments.message.emptyHint' },
        filtered: { titleKey: 'lis.instruments.message.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class InstrumentMessagesPage {
  protected readonly statuses = MESSAGE_STATUSES;
  protected readonly statusColor = statusColor;

  private readonly view = inject(MessagesView);
  private readonly store = injectDataTable<InstrumentMessageRow>();
  private readonly modals = inject(ModalService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly inbox = this.view.inbox;

  /** Analyser names by id — a message carries the id only. */
  private readonly names = toSignal(
    inject(InstrumentsApi)
      .lookup()
      .pipe(
        map((items) => new Map(items.map((item) => [String(item._id), String(item.label)]))),
        catchError(() => of(new Map<string, string>())),
      ),
    { initialValue: new Map<string, string>() },
  );
  protected readonly instrumentName = computed(() => {
    const names = this.names();
    return (id: string | null | undefined) => (id ? names.get(String(id)) ?? '—' : '—');
  });

  protected show(inbox: boolean): void {
    if (this.view.inbox() === inbox) return;
    this.view.inbox.set(inbox);
    this.store.revalidate();
  }

  protected open(row: InstrumentMessageRow): void {
    const ref = this.modals.open(InstrumentMessageModal, { data: { id: row._id } }, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((changed) => {
      if (changed) this.store.revalidate();
    });
  }

  protected summary(row: InstrumentMessageRow): string {
    const o = row.outcome ?? { applied: [], refused: [], unmappedCodes: [], notOrdered: [], skipped: [] };
    const parts: string[] = [];
    if (o.applied?.length) parts.push(`✓ ${o.applied.map((a) => a.testName).filter(Boolean).join(', ')}`);
    if (o.refused?.length) parts.push(`✕ ${o.refused.map((r) => r.code).join(', ')}`);
    if (o.orderedCodes?.length) parts.push(`→ ${o.orderedCodes.join(', ')}`);
    return parts.join('  ·  ') || `${row.records?.length ?? 0}`;
  }
}
