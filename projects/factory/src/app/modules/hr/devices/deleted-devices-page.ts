import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { AttendanceDevicesApi } from '../data-access/hr.api';
import { AttendanceDeviceRow } from '../data-access/hr.models';

/**
 * The restore queue for capture devices.
 *
 * Its own screen because a device has a `deviceId` and a name but no `code`,
 * which is the column the shared screen leads with.
 *
 * A restored device keeps its key: only the record was soft-deleted, so the
 * terminal that was pushing before can push again without being re-enrolled.
 */
@Component({
  selector: 'app-deleted-devices-page',
  templateUrl: './deleted-devices-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, Btn, TooltipDirective, HasPermDirective],
  providers: [
    provideDataTable<AttendanceDeviceRow>({
      fetch: (query) =>
        inject(AttendanceDevicesApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'deviceId', labelKey: 'factory.attendanceDevices.fields.deviceId', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'location', labelKey: 'factory.attendanceDevices.fields.location' },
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
export class DeletedDevicesPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<AttendanceDeviceRow>({
    api: AttendanceDevicesApi,
    messageKey: 'factory.attendanceDevices.restoreMessage',
    restoredToastKey: 'factory.attendanceDevices.restored',
  });
}
