import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService, provideModal } from '@space/ui-modal';
import { Icon, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { onLabChanges } from '../../core/realtime/live-changes';
import { HomeVisitsApi } from './data-access/home-visits.api';
import { HOME_VISIT_STATUSES, HomeVisitRow } from './data-access/home-visits.models';
import { HomeVisitModal } from './home-visit-modal';
import { HomeVisitStatusBadge } from './home-visit-status-badge';

/**
 * `/home-visits` — the home visits patients booked on the laboratory's page,
 * newest first (the owner, 2026-11-28). A row opens the request: who, where
 * (with the map), when they asked for, the prescription — and the call,
 * the WhatsApp, and the answer (confirmed for a time, done, cancelled).
 *
 * A booking arrives in the bell of everyone at reception, and the list
 * follows on its own (`homeVisits` changes), on every PC that has it open.
 * `?open=<id>` opens one — where the bell sends.
 */
@Component({
  selector: 'app-home-visits-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, FilterMenu, FilterField, FilterColumn, Select, Option, Icon, DatePipe, HomeVisitStatusBadge],
  templateUrl: './home-visits-page.html',
  providers: [
    ...provideModal(),
    provideDataTable<HomeVisitRow>({
      fetch: (query) => inject(HomeVisitsApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'lis.homeVisits.fields.request', fixed: true },
        { key: 'preferredDate', labelKey: 'lis.homeVisits.fields.when' },
        { key: 'area', labelKey: 'lis.homeVisits.fields.area' },
        { key: 'requestStatus', labelKey: 'common.status' },
        { key: 'createdAt', labelKey: 'lis.homeVisits.fields.bookedAt', hideable: true },
      ],
      limiter: true,
      filter: { active: true, columns: ['requestStatus'] },
      emptyState: {
        empty: { illustration: 'box', titleKey: 'lis.homeVisits.emptyTitle', descriptionKey: 'lis.homeVisits.emptyHint' },
        filtered: { titleKey: 'lis.homeVisits.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class HomeVisitsPage {
  protected readonly statuses = HOME_VISIT_STATUSES;

  private readonly store = injectDataTable<HomeVisitRow>();
  /** A booking made on a patient's phone, or answered on another PC: the list follows. */
  private readonly live = onLabChanges(['homeVisits'], () => this.store.revalidate());
  private readonly modals = inject(ModalService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  constructor() {
    this.route.queryParamMap.pipe(takeUntilDestroyed(inject(DestroyRef))).subscribe((query) => {
      const id = query.get('open');
      if (!id) return;
      void this.router.navigate([], { relativeTo: this.route, queryParams: { open: null }, queryParamsHandling: 'merge', replaceUrl: true });
      this.openId(id);
    });
  }

  protected open(row: HomeVisitRow): void {
    this.openId(row._id, row);
  }

  private openId(id: string, row?: HomeVisitRow): void {
    this.modals
      .open(HomeVisitModal, { data: { id, row } }, 'center')
      .closed.subscribe((changed) => {
        if (changed) this.store.revalidate();
      });
  }

  protected areaOf(row: HomeVisitRow): string {
    return row.address?.area || row.address?.line || '';
  }
}
