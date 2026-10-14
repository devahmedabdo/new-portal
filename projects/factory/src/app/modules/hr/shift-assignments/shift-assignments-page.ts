import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ShiftAssignmentsApi } from '../data-access/hr.api';
import { ShiftAssignmentRow, isCurrentPeriod, shiftSpan } from '../data-access/hr.models';
import { ShiftAssignmentFormModal } from './shift-assignment-form-modal';

/**
 * The shift timeline (`/hr/shift-assignments`) — which shift each employee
 * worked, over time.
 *
 * This is the SOURCE OF TRUTH for which shift applied on a given date. The
 * employee record's own `shiftId` is a denormalised *current* shift the server
 * maintains from these rows so pickers do not have to walk the timeline; it is
 * never written here.
 *
 * The open-ended period — the one with no end date — is the shift somebody is
 * on now, and there is at most one per person. It is badged rather than left as
 * a blank cell, because "no end date" is a fact about the row, not a missing
 * value somebody forgot to fill in.
 */
@Component({
  selector: 'app-shift-assignments-page',
  templateUrl: './shift-assignments-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ShiftAssignmentRow>({
      fetch: (query) => inject(ShiftAssignmentsApi).list(query),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'shift', labelKey: 'factory.hr.fields.shift' },
        { key: 'times', labelKey: 'factory.shifts.fields.times', hideable: true },
        { key: 'effectiveFrom', labelKey: 'factory.shiftAssignments.fields.from' },
        { key: 'effectiveTo', labelKey: 'factory.shiftAssignments.fields.to' },
        { key: 'notes', labelKey: 'factory.common.fields.notes', hideable: true },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.shiftAssignments.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'shiftId'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.shiftAssignments.emptyTitle',
          descriptionKey: 'factory.shiftAssignments.emptyHint',
          actions: [
            {
              labelKey: 'factory.shiftAssignments.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.shiftAssignmentsCreate,
              run: () => inject(ModalRouteService).openParam('assignment', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.shiftAssignments.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ShiftAssignmentsPage {
  protected readonly PERM = PERM;
  protected readonly isCurrent = isCurrentPeriod;
  protected readonly span = shiftSpan;

  private readonly api = inject(ShiftAssignmentsApi);
  private readonly store = injectDataTable<ShiftAssignmentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly assignmentRoute = injectModalHost().bind({
    param: 'assignment',
    open: (value: unknown) => {
      const ref = this.modalService.open(ShiftAssignmentFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        /*
         * A succession closes the PREVIOUS period server-side, so the row above
         * the new one is stale too — the whole page is re-read rather than the
         * saved row patched in.
         */
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected remove(row: ShiftAssignmentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.shiftAssignments.deleteTitle',
        messageKey: 'factory.shiftAssignments.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.shiftAssignments.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
