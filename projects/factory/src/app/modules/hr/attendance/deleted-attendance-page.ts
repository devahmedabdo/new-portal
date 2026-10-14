import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ListQuery } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { AttendanceApi } from '../data-access/hr.api';
import { AttendanceRow } from '../data-access/hr.models';

/**
 * The restore queue for attendance.
 *
 * Restoring is not a nicety here, it is the DOCUMENTED way to bring a day back.
 * One record per person per day is a unique index that covers deleted rows too,
 * so a deleted day still holds its slot: posting it again is refused with a 422
 * on `date`, and the only way back is this screen.
 *
 * Like the shift timeline's queue, it does not reuse the shared
 * `DeletedRecordsPage` — that screen renders a code and a name, and a day has
 * neither. What identifies one is who and when.
 */
@Component({
  selector: 'app-deleted-attendance-page',
  templateUrl: './deleted-attendance-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    DatePipe,
  ],
  providers: [
    provideDataTable<AttendanceRow>({
      fetch: (query: ListQuery) =>
        inject(AttendanceApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'date', labelKey: 'factory.attendance.fields.date', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'attendanceStatus', labelKey: 'factory.attendance.fields.status' },
        { key: 'deletedAt', labelKey: 'factory.common.fields.deletedAt', hideable: true },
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
export class DeletedAttendancePage {
  protected readonly PERM = PERM;

  private readonly api = inject(AttendanceApi);
  private readonly store = injectDataTable<AttendanceRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected restore(row: AttendanceRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deleted.restoreTitle',
        messageKey: 'factory.attendance.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () =>
          this.api
            .restore(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.attendance.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
