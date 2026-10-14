import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { LeaveBalancesApi } from '../data-access/hr.api';
import { LeaveBalanceRow } from '../data-access/hr.models';

/**
 * The restore queue for leave balances.
 *
 * Its own screen rather than the shared one: a balance has neither a code nor a
 * name — what identifies it is the employee, the leave type and the year.
 */
@Component({
  selector: 'app-deleted-leave-balances-page',
  templateUrl: './deleted-leave-balances-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    provideDataTable<LeaveBalanceRow>({
      fetch: (query) =>
        inject(LeaveBalancesApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'leaveType', labelKey: 'factory.leaveBalances.fields.leaveType' },
        { key: 'year', labelKey: 'factory.leaveBalances.fields.year' },
        { key: 'entitledDays', labelKey: 'factory.leaveBalances.fields.entitled' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.deleted.search' },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deleted.emptyTitle',
          descriptionKey: 'factory.deleted.emptyHint',
        },
        filtered: {
          titleKey: 'factory.deleted.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedLeaveBalancesPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<LeaveBalanceRow>({
    api: LeaveBalancesApi,
    restoredToastKey: 'factory.leaveBalances.restored',
  });
}
