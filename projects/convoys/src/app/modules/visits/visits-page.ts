import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Badge, Btn, Option, Select, TooltipDirective } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  Toolbar,
  injectDataTable,
  provideDataTable,
} from '@space/ui-entity';
import { combineLatest, map, of, tap } from 'rxjs';

import { ConvoysStore } from '../../core/data/convoys.store';
import { Visit } from '../../core/data/models';
import { visitTotals } from '../../core/data/money';
import { VisitsStore } from '../../core/data/visits.store';
import { PrintingService } from '../../core/print/printing.service';
import { ExcelService } from '../../core/export/excel.service';
import { MoneyPipe } from '../../shared/money.pipe';
import { StatusBadge } from '../../shared/status-badge';
import { Toaster } from '../../shared/toaster';
import { VisitDetailModal } from './visit-detail-modal';
import { ALL_CONVOYS, CONVOY_SCOPE, pageVisits } from './visit-list';

/**
 * Patients (`/visits`).
 *
 * Scoped to the current convoy by default, with the scope itself offered as a
 * filter — the old screen listed every patient ever registered, which is why
 * its export was called "data" and meant nothing in particular.
 *
 * The table is driven by the shared data-table over an in-memory source, so
 * search, filters, sort and paging behave exactly as they do on a server-backed
 * screen; the difference is that the fetch re-runs whenever the underlying
 * collection changes, so saving in the modal repaints the row behind it.
 */
@Component({
  selector: 'app-visits-page',
  templateUrl: './visits-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    MoneyPipe,
    StatusBadge,
  ],
  providers: [
    provideDataTable<Visit>({
      fetch: (query) => {
        const visits = inject(VisitsStore);
        const convoys = inject(ConvoysStore);
        // The active convoy is part of the query as far as this list is
        // concerned, so switching it in the header re-runs the fetch.
        return combineLatest([visits.changes$, convoys.activeId$]).pipe(
          map(([rows, activeId]) => pageVisits(rows, query, activeId)),
        );
      },

      headerKeys: [
        { key: 'code', labelKey: 'cv.visits.fields.code', sortable: true, class: 'w-20' },
        { key: 'name', labelKey: 'cv.visits.fields.patient', sortable: true, fixed: true },
        { key: 'tests', labelKey: 'cv.visits.fields.tests', hideable: true },
        { key: 'total', labelKey: 'cv.visits.fields.gross', sortable: true, class: 'w-28' },
        { key: 'paid', labelKey: 'cv.visits.fields.paid', class: 'w-28' },
        { key: 'due', labelKey: 'cv.visits.fields.due', sortable: true, class: 'w-28' },
        { key: 'payment', labelKey: 'cv.visits.fields.payment', class: 'w-32' },
        { key: 'delivery', labelKey: 'cv.visits.fields.delivery', class: 'w-32' },
        { key: 'createdAt', labelKey: 'cv.visits.fields.date', sortable: true, hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'cv.visits.searchPlaceholder' },
      // Only the plain column filters: the date range declares its own segment on
      // its `*filterField`, which is what the funnel counts.
      filter: { active: true, columns: ['payment', 'delivery', CONVOY_SCOPE] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'cv.visits.emptyTitle',
          descriptionKey: 'cv.visits.emptyHint',
          actions: [
            {
              labelKey: 'cv.visits.add',
              icon: 'user-add',
              variant: 'primary',
              run: () => void inject(Router).navigate(['/register']),
            },
          ],
        },
        filtered: {
          titleKey: 'cv.visits.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class VisitsPage {
  protected readonly ALL_CONVOYS = ALL_CONVOYS;

  private readonly visits = inject(VisitsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly table = injectDataTable<Visit>();
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);
  private readonly printing = inject(PrintingService);
  private readonly excel = inject(ExcelService);

  protected readonly convoyList = this.convoys.sorted;
  protected readonly activeConvoy = this.convoys.active;

  protected totals(visit: Visit) {
    return visitTotals(visit);
  }

  protected open(visit: Visit): void {
    this.modals.open(VisitDetailModal, { data: { id: visit.id } }, 'top');
  }

  protected print(visit: Visit, event: Event): void {
    event.stopPropagation();
    this.printing.printReceipt(visit);
  }

  protected toggleDelivered(visit: Visit, event: Event): void {
    event.stopPropagation();
    this.visits.setDelivered(visit.id, !visit.delivered);
  }

  protected settle(visit: Visit, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'cv.visits.settleTitle',
        messageKey: 'cv.visits.settleMessage',
        color: 'success',
        action: () => of(null).pipe(tap(() => this.visits.settle(visit.id))),
      })
      .then((ok) => {
        if (ok) this.toaster.success('cv.visits.settled');
      });
  }

  protected remove(visit: Visit, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'cv.visits.deleteTitle',
        messageKey: 'cv.visits.deleteMessage',
        color: 'error',
        action: () => of(null).pipe(tap(() => this.visits.remove(visit.id))),
      })
      .then((ok) => {
        if (ok) this.toaster.deleted('cv.visits.deleted');
      });
  }

  /** Everything the current filters match, paging lifted. */
  private filtered(): readonly Visit[] {
    const { items } = pageVisits(
      this.visits.all(),
      { ...this.table.currentQuery(), page: 1, limit: Number.MAX_SAFE_INTEGER },
      this.convoys.activeIdValue(),
    );
    return items;
  }

  protected exportExcel(): void {
    void this.excel.exportVisits(this.filtered(), this.activeConvoy());
  }

  protected printList(): void {
    this.printing.printWorklist(this.filtered());
  }

}
