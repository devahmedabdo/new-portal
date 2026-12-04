import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { provideModal } from '@space/ui-modal';
import { Btn, Option, Select } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  presetRange,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';
import { filter, map } from 'rxjs';

import { VISIT_PRIORITIES, VISIT_STATUSES } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { VisitsApi } from '../data-access/visits.api';
import { VisitRow, visitPatient } from '../data-access/visits.models';
import { VisitWorkspace } from '../workspace/visit-workspace';
import { onLabChanges } from '../../../core/realtime/live-changes';
import { VISITS_TODAY_STATE } from './visits-today';

/**
 * Visits (`/visits`) — the lab's worklist, split in two: the visits on one side,
 * the one being worked on the other (API guide section 5.5).
 *
 * The open visit lives in the URL as `?selected=<id>`, so a reload, the browser
 * back button or a shared link keeps it; `/visits/:id` redirects here. A new
 * visit and an edit each have a page of their own — `/visits/new` and
 * `/visits/:id/edit` — which come back here with the visit selected.
 *
 * A visit's status is DERIVED from its items, so the list is read-only. The
 * writes happen in the workspace, which reports each one so the list refetches
 * and the status badge beside the name follows.
 *
 * Searching reads the visit code only — that is all the server searches — so a
 * patient is found through the patient filter, which looks names up. The period
 * is one range picker (`DateRangeFilter`) sending exact instants of the
 * viewer's day, and it rests on today: see the constructor.
 */
@Component({
  selector: 'app-visits-page',
  templateUrl: './visits-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'flex  min-h-0 flex-col' },
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Select,
    Option,
    Btn,
    HasPermDirective,
    StatusBadge,
    DatePipe,
    VisitWorkspace,
  ],
  providers: [
    // The workspace's own modals: sample collection, result entry, adding tests.
    ...provideModal(),
    provideDataTable<VisitRow>({
      fetch: (query) => inject(VisitsApi).list(query),

      headerKeys: [
        { key: 'patient', labelKey: 'lis.visits.fields.patient', fixed: true },
      ],

      search: { placeholder: 'lis.visits.searchPlaceholder' },
      filter: { active: true, columns: ['createdAt', 'status', 'priority', 'patient'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.visits.emptyTitle',
          descriptionKey: 'lis.visits.emptyHint',
        },
        filtered: {
          titleKey: 'lis.visits.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class VisitsPage {
  protected readonly PERM = PERM;
  protected readonly statuses = VISIT_STATUSES;
  protected readonly priorities = VISIT_PRIORITIES;
  protected readonly patientOf = visitPatient;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly store = injectDataTable<VisitRow>();
  /** Another PC added, cancelled, collected or billed a visit, or entered its results: the list follows, quietly. */
  private readonly live = onLabChanges(['visits', 'results', 'payments'], () => this.store.revalidate());

  /** The visit open in the workspace, read from the URL on every change. */
  protected readonly selectedId = toSignal(
    this.route.queryParamMap.pipe(map((params) => params.get('selected'))),
    { initialValue: this.route.snapshot.queryParamMap.get('selected') },
  );

  constructor() {
    // `?visit=new` opened the old new-visit modal; a bookmark of it still works.
    if (this.route.snapshot.queryParamMap.get('visit') === 'new') {
      void this.router.navigate(['/visits/new'], { replaceUrl: true });
    }

    /*
     * The desk works on TODAY, so that is where the list RESTS: declared as the
     * period's default, it is applied like any other filter — the fetch and the
     * URL carry it, the picker shows it — but the funnel shows no filter count until
     * somebody picks another period, and Reset comes back to today rather than
     * to every visit ever recorded.
     *
     * Declared before the check below, so a reload of the URL today's filter
     * wrote is read as the resting state and not as a period somebody chose.
     */
    const today = presetRange('today');
    this.store.setFilterDefault('createdAt', 'range-date', today);

    /*
     * Applied only on a clean open: a link that already carries a period,
     * another filter or a search is left exactly as it was shared, and so is
     * one that opens a particular visit — narrowing to today would drop the
     * very visit the link was sent for out of the list beside it.
     *
     * Set before the first fetch, so the list loads today's visits once rather
     * than loading everything and then narrowing.
     */
    const opensOneVisit = this.route.snapshot.queryParamMap.has('selected');
    if (!opensOneVisit && !this.store.filtered()) {
      this.store.setFilter('createdAt', 'range-date', today);
      this.store.commitFilters();
    }

    /*
     * The header's "Today's visits" while this list is ALREADY open — on last
     * week, say: the router reuses the page, so nothing above runs again, and
     * the list would stay on last week under a button that said today. Its
     * link drops the URL's query (the open visit with it); this puts the list
     * back where it rests, search cleared. A fresh open lands here too, already
     * resting, and changes nothing. Today is worked out again: a list left open
     * overnight would otherwise go back to yesterday.
     */
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        filter(() => this.router.lastSuccessfulNavigation()?.extras.state?.[VISITS_TODAY_STATE] === true),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.store.setFilterDefault('createdAt', 'range-date', presetRange('today'));
        this.store.reset();
      });
  }

  protected select(visit: VisitRow): void {
    this.setSelected(visit._id);
  }

  /** Narrow screens: back from the open visit to the list. */
  protected clearSelection(): void {
    this.setSelected(null);
  }

  /** A test on the open visit moved on: refetch, so its badge follows. */
  protected refreshList(): void {
    this.store.revalidate();
  }

  private setSelected(id: string | null): void {
    // Merged, so the list's own search, filters and page stay as they are.
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { selected: id },
      queryParamsHandling: 'merge',
    });
  }
}
