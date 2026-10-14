import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Badge, Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { OvertimeApi } from '../data-access/hr.api';
import { OvertimeRow, splitMinutes } from '../data-access/hr.models';

/**
 * The restore queue for overtime claims.
 *
 * A claim has a code but no name, so the shared screen would leave a column
 * blank on every row — and the decision and the hours are what identify one.
 */
@Component({
  selector: 'app-deleted-overtime-page',
  templateUrl: './deleted-overtime-page.html',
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
  ],
  providers: [
    provideDataTable<OvertimeRow>({
      fetch: (query) =>
        inject(OvertimeApi)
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
        { key: 'date', labelKey: 'factory.attendance.fields.date' },
        { key: 'minutes', labelKey: 'factory.overtime.fields.hours' },
        {
          key: 'requestStatus',
          labelKey: 'factory.leaveRequests.fields.status',
        },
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
export class DeletedOvertimePage {
  protected readonly PERM = PERM;
  protected readonly split = splitMinutes;

  protected readonly restore = injectRestoreAction<OvertimeRow>({
    api: OvertimeApi,
    restoredToastKey: 'factory.overtime.restored',
  });
}
