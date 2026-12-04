import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { Badge, Btn, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { ModalService, provideModal } from '@space/ui-modal';

import { MergeApi } from './data-access/merge.api';
import { DuplicateGroup, MergeAllFilters } from './data-access/merge.models';
import { MergeAllData, MergeAllModal } from './merge-all-modal';
import { injectOpenMerge, MERGE_DONE, MERGE_KIND } from './merge-kind';

/**
 * The possible duplicates: names that fold alike, two records or more, most
 * first (`GET /merge/<kind>/duplicates`). A SUGGESTION — a row opens the
 * records side by side, and nothing is merged until a person ticks the ones
 * that are the same.
 */
@Component({
  selector: 'app-duplicate-groups',
  templateUrl: './duplicate-groups.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, DataTable, Toolbar, FilterMenu, FilterField, FilterColumn, Select, Option, Badge, Btn],
  providers: [
    ...provideModal(),
    provideDataTable<DuplicateGroup>({
      fetch: (query) => inject(MergeApi).duplicates(inject(MERGE_KIND), query),
      headerKeys: [
        { key: 'name', labelKey: 'lis.merge.columns.name', fixed: true },
        { key: 'count', labelKey: 'lis.merge.columns.count' },
        { key: 'signs', labelKey: 'lis.merge.columns.signs' },
        { key: 'span', labelKey: 'lis.merge.columns.span', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'lis.merge.searchPlaceholder' },
      filter: { active: true, columns: ['gender', 'birth', 'min'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.merge.emptyTitle',
          descriptionKey: 'lis.merge.emptyHint',
        },
        filtered: {
          titleKey: 'lis.merge.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DuplicateGroups {
  protected readonly kind = inject(MERGE_KIND);
  private readonly store = injectDataTable<DuplicateGroup>();
  private readonly openMerge = injectOpenMerge();

  private readonly modals = inject(ModalService);
  private readonly done = inject(MERGE_DONE);

  constructor() {
    this.done.pipe(takeUntilDestroyed()).subscribe(() => this.store.revalidate());
  }

  protected review(group: DuplicateGroup): void {
    this.openMerge(this.kind, group.ids);
  }

  /**
   * «دمج الكل» — every group of the list as it is filtered now (the owner,
   * 2026-12-01: «دمج كل الجدول»), after a window that says what it will do.
   */
  protected mergeAll(): void {
    const ref = this.modals.open<MergeAllModal, MergeAllData, boolean | undefined>(
      MergeAllModal,
      { data: { kind: this.kind, filters: this.filters() } },
      'top',
    );
    ref.closed.subscribe((changed) => {
      if (changed) this.done.next('all');
    });
  }

  /** The list's search and filters, as the merge of the whole list takes them. */
  private filters(): MergeAllFilters {
    const query = this.store.currentQuery();
    const columns = (query.columns ?? {}) as Record<string, unknown>;
    const search = typeof query.search === 'string' ? query.search.trim() : '';
    const filters: MergeAllFilters = {};
    if (search) filters.search = search;
    for (const key of ['gender', 'birth'] as const) {
      if (columns[key] != null && columns[key] !== '') filters[key] = String(columns[key]);
    }
    if (columns['min'] != null && columns['min'] !== '') filters.min = Number(columns['min']);
    return filters;
  }
}
