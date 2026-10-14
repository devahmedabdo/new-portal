import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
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
import { EmployeesApi, ShiftsApi } from '../data-access/hr.api';
import { ShiftRow, shiftDuration, shiftSpan, usableValue } from '../data-access/hr.models';
import { ShiftFormModal } from './shift-form-modal';

/**
 * Shifts (`/hr/shifts`) — the working patterns the factory runs.
 *
 * A shift is what attendance measures lateness and overtime AGAINST, so the
 * numbers on this screen decide everybody's scoring. That is also why the times
 * and the net duration are columns rather than detail-only fields: "Night"
 * alone does not tell a supervisor which pattern they are looking at.
 *
 * A shift definition says nothing about WHO works it — that is the shift
 * timeline, which records dated periods per employee so somebody moving from
 * mornings to nights in March keeps February scored against mornings.
 *
 * RETIRING, NOT DELETING, is the intended way to withdraw a pattern. A
 * deactivated shift drops out of the pickers but still scores attendance for
 * anyone already on it; deleting is refused outright while anything references
 * it, which is why the delete here explains the alternative rather than just
 * failing.
 */
@Component({
  selector: 'app-shifts-page',
  templateUrl: './shifts-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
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
    provideDataTable<ShiftRow>({
      fetch: (query) => inject(ShiftsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'times', labelKey: 'factory.shifts.fields.times' },
        { key: 'duration', labelKey: 'factory.shifts.fields.duration' },
        { key: 'breakMinutes', labelKey: 'factory.shifts.fields.break', hideable: true },
        { key: 'grace', labelKey: 'factory.shifts.fields.grace', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.shifts.searchPlaceholder' },
      filter: { active: true, columns: ['isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.shifts.emptyTitle',
          descriptionKey: 'factory.shifts.emptyHint',
          actions: [
            {
              labelKey: 'factory.shifts.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.shiftsCreate,
              run: () => inject(ModalRouteService).openParam('shift', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.shifts.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ShiftsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly span = shiftSpan;
  protected readonly duration = shiftDuration;

  private readonly api = inject(ShiftsApi);
  private readonly employees = inject(EmployeesApi);
  private readonly store = injectDataTable<ShiftRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly shiftRoute = injectModalHost().bind({
    param: 'shift',
    open: (value: unknown) => {
      const ref = this.modalService.open(ShiftFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Retire or reinstate a pattern.
   *
   * A retired shift keeps scoring attendance for anyone already on it — it only
   * stops being offered for new assignments. Withdrawing a pattern that people
   * are mid-week on must not zero their hours.
   */
  protected toggleActive(row: ShiftRow): void {
    const next = !row.isActive;
    this.api
      .setActive(row._id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: next ? 'check-mark' : 'pause',
          message: this.transloco.translate(
            next ? 'factory.hr.activated' : 'factory.hr.deactivated',
          ),
          type: next ? 'success' : 'warning',
        });
        this.store.revalidate();
      });
  }

  /**
   * A shift anybody currently works cannot be deleted — offer to show them.
   *
   * This catches only the commonest of the three references the server refuses
   * on; a timeline period or a scored attendance row blocks the delete just as
   * hard, and neither is countable from here. So the delete below still handles
   * the refusal rather than assuming this check cleared the way.
   */
  protected remove(row: ShiftRow): void {
    this.employees
      .byShift(row._id, { limit: 1 })
      .pipe(
        map((page) =>
          page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (worked) => (worked > 0 ? this.showEmployees(row) : this.confirmDelete(row)),
        error: () => this.confirmDelete(row),
      });
  }

  private showEmployees(row: ShiftRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.shifts.inUseTitle',
        messageKey: 'factory.shifts.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.hr.viewEmployees',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/hr/employees'], {
          queryParams: { 'f.shiftId': row._id },
        });
      });
  }

  private confirmDelete(row: ShiftRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.shifts.deleteTitle',
        messageKey: 'factory.shifts.deleteMessage',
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
          message: this.transloco.translate('factory.shifts.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
