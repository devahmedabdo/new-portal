import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { Badge, Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { LeaveRequestsApi } from '../data-access/hr.api';
import { LeaveRequestRow } from '../data-access/hr.models';

/**
 * The restore queue for leave requests.
 *
 * A request has a code but no name, so the shared screen would render a blank
 * column on every row — and the decision on it is the thing worth seeing here,
 * which that screen has no place for.
 */
@Component({
  selector: 'app-deleted-leave-requests-page',
  templateUrl: './deleted-leave-requests-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    provideDataTable<LeaveRequestRow>({
      fetch: (query) =>
        inject(LeaveRequestsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'leaveType', labelKey: 'factory.leaveBalances.fields.leaveType' },
        { key: 'dates', labelKey: 'factory.leaveRequests.fields.dates' },
        { key: 'requestStatus', labelKey: 'factory.leaveRequests.fields.status' },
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
export class DeletedLeaveRequestsPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<LeaveRequestRow>({
    api: LeaveRequestsApi,
    restoredToastKey: 'factory.leaveRequests.restored',
  });
}
