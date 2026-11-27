import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select } from '@space/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { ErrorCountsService } from '../../core/errors/error-counts.service';
import { ErrorReportsApi } from './data-access/error-reports.api';
import { ERROR_STATES, ErrorGroupRow } from './data-access/error-reports.models';
import { ErrorDetailModal, ErrorDetailData } from './error-detail-modal';

/**
 * Errors (`/errors`) — what failed at the customers: the cloud's servers, the
 * screens in their browsers, laboratories' own servers and desktop apps, each
 * failure ONE row however often it happened. Opens on the open ones, newest
 * failure first. See `apps/admin/src/modules/error-reports/FRONTEND.md`.
 */
@Component({
  selector: 'app-error-reports-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, FilterMenu, FilterField, FilterColumn, Select, Option, Badge, Btn, DatePipe],
  providers: [
    ...provideModal(),
    provideDataTable<ErrorGroupRow>({
      fetch: (query) => inject(ErrorReportsApi).list(query),
      headerKeys: [
        { key: 'title', labelKey: 'portal.errors.fields.title', fixed: true },
        { key: 'app', labelKey: 'portal.errors.fields.app' },
        { key: 'count', labelKey: 'portal.errors.fields.count' },
        { key: 'tenants', labelKey: 'portal.errors.fields.tenants', hideable: true },
        { key: 'lastSeenAt', labelKey: 'portal.errors.fields.lastSeen' },
        { key: 'state', labelKey: 'portal.errors.fields.state' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'portal.errors.searchPlaceholder' },
      filter: { active: true, columns: ['state', 'app', 'deployment'] },
      emptyState: {
        empty: { illustration: 'box', titleKey: 'portal.errors.emptyTitle', descriptionKey: 'portal.errors.emptyHint' },
        filtered: { titleKey: 'portal.errors.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
  template: `
    <ng-container *transloco="let t">
      <app-data-table [stickyHeader]="true">
        <app-toolbar>
          <app-filter-menu>
            <ng-template filterField="state" [label]="t('portal.errors.fields.state')">
              <sa-select class="w-full" filterColumn>
                <sa-option value="" [label]="t('common.all')"></sa-option>
                @for (state of states; track state) {
                  <sa-option [value]="state" [label]="t('portal.errors.states.' + state)"></sa-option>
                }
              </sa-select>
            </ng-template>
            <ng-template filterField="app" [label]="t('portal.errors.fields.app')">
              <sa-select class="w-full" filterColumn>
                <sa-option value="" [label]="t('common.all')"></sa-option>
                @for (app of apps; track app) {
                  <sa-option [value]="app" [label]="t('portal.errors.apps.' + app)"></sa-option>
                }
              </sa-select>
            </ng-template>
            <ng-template filterField="deployment" [label]="t('portal.errors.fields.deployment')">
              <sa-select class="w-full" filterColumn>
                <sa-option value="" [label]="t('common.all')"></sa-option>
                <sa-option value="cloud" [label]="t('portal.errors.deployments.cloud')"></sa-option>
                <sa-option value="offline" [label]="t('portal.errors.deployments.offline')"></sa-option>
              </sa-select>
            </ng-template>
          </app-filter-menu>
        </app-toolbar>

        <ng-template #rowTpl let-row>
          <td class="max-w-md px-4 py-3" data-error-row>
            <span class="block truncate font-medium text-ink" [title]="row.title">{{ row.title }}</span>
            <span class="block truncate font-mono text-[11px] text-ink-secondary" dir="ltr">{{ row.where }}</span>
          </td>
          <td class="px-4 py-3 text-xs">
            {{ t('portal.errors.apps.' + row.app) }}
            @if (row.deployment === 'offline') {
              <sa-badge color="warning" [full_rounded]="true" classes="ms-1">{{ t('portal.errors.deployments.offline') }}</sa-badge>
            }
          </td>
          <td class="px-4 py-3 font-semibold">{{ row.count }}</td>
          <td class="px-4 py-3 text-xs text-ink-secondary">{{ row.tenants?.slice(0, 3)?.join('، ') }}{{ row.tenants?.length > 3 ? ' +' + (row.tenants.length - 3) : '' }}</td>
          <td class="px-4 py-3 text-xs text-ink-secondary">{{ row.lastSeenAt | date: 'yyyy-MM-dd HH:mm' }}</td>
          <td class="px-4 py-3">
            <sa-badge [color]="row.state === 'open' ? 'error' : row.state === 'resolved' ? 'success' : 'neutral'" [full_rounded]="true">
              {{ t('portal.errors.states.' + row.state) }}
            </sa-badge>
            @if (row.reopened && row.state === 'open') {
              <sa-badge color="error" [full_rounded]="true" classes="ms-1">{{ t('portal.errors.reopened', { count: row.reopened }) }}</sa-badge>
            }
          </td>
          <td class="px-4 py-3">
            <sa-btn variant="" icon="eye" (clicked)="open(row)" data-error-open>{{ t('portal.errors.actions.details') }}</sa-btn>
          </td>
        </ng-template>
      </app-data-table>
    </ng-container>
  `,
})
export class ErrorReportsPage {
  protected readonly states = ERROR_STATES;
  protected readonly apps = ['lab-api', 'admin-api', 'lab-web', 'portal-web', 'desktop'];

  private readonly modals = inject(ModalService);
  private readonly store = injectDataTable<ErrorGroupRow>();
  private readonly counts = inject(ErrorCountsService);

  constructor() {
    /*
     * The list RESTS on what waits for a decision: the open errors. Declared as
     * the default, so the funnel shows no filter and Reset comes back here; applied
     * only on a clean open, so a shared link keeps the filter it was sent with.
     */
    this.store.setFilterDefault('state', 'column', 'open');
    if (!this.store.filtered()) {
      this.store.setFilter('state', 'column', 'open');
      this.store.commitFilters();
    }
  }

  protected open(row: ErrorGroupRow): void {
    const ref = this.modals.open(ErrorDetailModal, { data: { id: row._id } satisfies ErrorDetailData }, 'top');
    ref.closed.subscribe((changed) => {
      if (!changed) return;
      this.store.revalidate();
      this.counts.refresh();
    });
  }
}
