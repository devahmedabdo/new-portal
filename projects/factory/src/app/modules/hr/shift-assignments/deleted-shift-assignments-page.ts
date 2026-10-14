import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ShiftAssignmentsApi } from '../data-access/hr.api';
import { ShiftAssignmentRow, isCurrentPeriod, shiftSpan } from '../data-access/hr.models';

/**
 * The restore queue for the shift timeline.
 *
 * This does NOT reuse the shared `DeletedRecordsPage`, and the reason is the
 * one that screen states about users and roles: it renders a code and a name,
 * and a dated period has neither. Folding periods in would give two columns
 * that are blank on every row, and hide the only three facts that identify one
 * — who, which shift, and over what dates.
 *
 * Restoring matters more here than elsewhere. A gap in the timeline is not a
 * missing row, it is a stretch of days with no shift to score attendance
 * against, so the way back from a mistaken delete has to exist.
 */
@Component({
  selector: 'app-deleted-shift-assignments-page',
  templateUrl: './deleted-shift-assignments-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    provideDataTable<ShiftAssignmentRow>({
      fetch: (query) =>
        inject(ShiftAssignmentsApi)
          .deleted(query)
          .pipe(
            // The endpoint returns only deleted rows, so this is normally a
            // no-op — but a live period under a "restore" heading would be
            // actively misleading.
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'shift', labelKey: 'factory.hr.fields.shift' },
        { key: 'effectiveFrom', labelKey: 'factory.shiftAssignments.fields.from' },
        { key: 'effectiveTo', labelKey: 'factory.shiftAssignments.fields.to' },
        { key: 'status', labelKey: 'common.status' },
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
export class DeletedShiftAssignmentsPage {
  protected readonly PERM = PERM;
  protected readonly isCurrent = isCurrentPeriod;
  protected readonly span = shiftSpan;

  private readonly api = inject(ShiftAssignmentsApi);
  private readonly store = injectDataTable<ShiftAssignmentRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected restore(row: ShiftAssignmentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deleted.restoreTitle',
        messageKey: 'factory.shiftAssignments.restoreMessage',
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
          message: this.transloco.translate('factory.shiftAssignments.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
