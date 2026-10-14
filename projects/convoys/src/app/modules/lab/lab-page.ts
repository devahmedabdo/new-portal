import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, CopyDirective, Option, Select, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  Toolbar,
  injectDataTable,
  provideDataTable,
} from '@space/ui-entity';
import { combineLatest, map } from 'rxjs';

import { ConvoysStore } from '../../core/data/convoys.store';
import { Visit } from '../../core/data/models';
import { VisitsStore } from '../../core/data/visits.store';
import { PrintingService } from '../../core/print/printing.service';
import { StatusBadge } from '../../shared/status-badge';
import { pageVisits } from '../visits/visit-list';

/**
 * The lab worklist (`/lab`).
 *
 * This screen belongs to the person running the samples, not to the desk: no
 * prices, no balances, nothing about who has paid. What it adds over the old
 * "helper" screen — which was reachable only by clicking the logo — is that
 * delivery can be marked from here, which is where it actually happens.
 *
 * The WhatsApp link is kept from the original, with the country code no longer
 * hardcoded into the URL for numbers that already carry one.
 */
@Component({
  selector: 'app-lab-page',
  templateUrl: './lab-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    CopyDirective,
    StatusBadge,
  ],
  providers: [
    provideDataTable<Visit>({
      fetch: (query) => {
        const visits = inject(VisitsStore);
        const convoys = inject(ConvoysStore);
        return combineLatest([visits.changes$, convoys.activeId$]).pipe(
          map(([rows, activeId]) => pageVisits(rows, query, activeId)),
        );
      },

      // Every column is hideable: the bench works this screen on whatever
      // display it has, and which columns earn their width there is not a
      // decision this file can make. The patient column stays pinned while it
      // is shown — `fixed` is about horizontal scrolling, not visibility.
      headerKeys: [
        { key: 'code', labelKey: 'cv.visits.fields.code', sortable: true, class: 'w-20', hideable: true },
        { key: 'name', labelKey: 'cv.visits.fields.patient', sortable: true, fixed: true, hideable: true },
        { key: 'age', labelKey: 'cv.register.age', class: 'w-20', hideable: true },
        { key: 'tests', labelKey: 'cv.visits.fields.tests', hideable: true },
        { key: 'delivery', labelKey: 'cv.visits.fields.delivery', class: 'w-36', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px', hideable: true },
      ],

      limiter: true,
      search: { placeholder: 'cv.lab.searchPlaceholder' },
      filter: { active: true, columns: ['delivery', 'test'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'cv.lab.emptyTitle',
          descriptionKey: 'cv.lab.emptyHint',
        },
        filtered: {
          titleKey: 'cv.lab.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class LabPage {
  private readonly visits = inject(VisitsStore);
  private readonly convoys = inject(ConvoysStore);
  private readonly table = injectDataTable<Visit>();
  private readonly printing = inject(PrintingService);

  /**
   * The tests actually ordered in this convoy, by code, named.
   *
   * Drawn from the visits rather than from the price list: a catalogue of 384
   * entries is not a filter, and every option here is one that will return
   * rows.
   */
  protected readonly testOptions = computed(() => {
    const seen = new Map<string, string>();
    for (const visit of this.visits.current()) {
      for (const test of visit.tests) {
        if (!seen.has(test.code)) seen.set(test.code, test.name);
      }
    }
    return [...seen]
      .map(([code, name]) => ({ code, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  });

  /** Whether the "undelivered only" shortcut is currently applied. */
  protected readonly pendingOnly = computed(
    () => this.table.filterValue('delivery', 'column') === 'false',
  );

  protected togglePending(): void {
    // Filters are staged by default and applied on commit, so a one-click
    // shortcut has to do both.
    this.table.setFilter('delivery', 'column', this.pendingOnly() ? null : 'false');
    this.table.commitFilters();
  }

  protected toggleDelivered(visit: Visit): void {
    this.visits.setDelivered(visit.id, !visit.delivered);
  }

  protected testList(visit: Visit): string {
    return visit.tests.map((test) => `(${test.code}) ${test.name}`).join('\n');
  }


  /**
   * `wa.me` wants a full international number with no punctuation. Egyptian
   * numbers are stored as `01…`, so the country code is added only when the
   * number does not already carry one — the old link prefixed `+2`
   * unconditionally and produced `+2+20…` for anyone who typed it in full.
   */
  protected whatsapp(phone: string): string {
    const digits = phone.replace(/\D/g, '');
    const international = digits.startsWith('20') ? digits : `20${digits.replace(/^0/, '')}`;
    return `https://wa.me/${international}`;
  }

  protected print(): void {
    const { items } = pageVisits(
      this.visits.all(),
      { ...this.table.currentQuery(), page: 1, limit: Number.MAX_SAFE_INTEGER },
      this.convoys.activeIdValue(),
    );
    this.printing.printWorklist(items);
  }
}
