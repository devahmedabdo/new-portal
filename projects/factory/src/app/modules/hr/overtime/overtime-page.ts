import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Badge,
  Btn,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { RejectRequestModal } from '../../../shared/requests/reject-request-modal';
import { OvertimeApi } from '../data-access/hr.api';
import {
  LeaveRequestStatus,
  OvertimeRow,
  canCancel,
  canDecide,
  canEditRequest,
  splitMinutes,
} from '../data-access/hr.models';
import { OvertimeFormModal } from './overtime-form-modal';

function isPendingQueue(): boolean {
  return !!inject(ActivatedRoute).snapshot.data['pendingOnly'];
}

/**
 * Overtime claims (`/hr/overtime`) — extra hours worked, and the decision.
 *
 * This exists apart from attendance because attendance cannot answer the only
 * question that matters here: whether the factory MEANT to pay for the hours.
 * Staying late to finish a job the supervisor asked for and staying late
 * because the bus was cancelled produce identical attendance rows.
 *
 * APPROVING BOOKS MONEY. It freezes the hourly rate and amount and writes a
 * payroll input line for the month — which is why cancelling is not its mirror
 * image: the line is left in place, because the period may already be closed and
 * silently removing a line from a month somebody reconciled is worse than
 * leaving it to be corrected deliberately.
 *
 * A claim with no amount is still useful — it records approved HOURS. The API
 * declines to derive an hourly rate from a monthly salary because doing so needs
 * a policy nobody has agreed, so the list shows hours as the primary figure and
 * money as the secondary one.
 */
@Component({
  selector: 'app-overtime-page',
  templateUrl: './overtime-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DatePipe,
    DecimalPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<OvertimeRow>({
      fetch: (query) => {
        const api = inject(OvertimeApi);
        return isPendingQueue() ? api.pending(query) : api.list(query);
      },

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'date', labelKey: 'factory.attendance.fields.date' },
        { key: 'minutes', labelKey: 'factory.overtime.fields.hours' },
        { key: 'rate', labelKey: 'factory.overtime.fields.rate' },
        { key: 'amount', labelKey: 'factory.overtime.fields.amount' },
        { key: 'requestStatus', labelKey: 'factory.leaveRequests.fields.status' },
        { key: 'source', labelKey: 'factory.overtime.fields.origin', hideable: true },
        { key: 'reason', labelKey: 'factory.leaveRequests.fields.reason', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.overtime.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'requestStatus', 'date'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.overtime.emptyTitle',
          descriptionKey: 'factory.overtime.emptyHint',
          actions: [
            {
              labelKey: 'factory.overtime.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.overtimeCreate,
              run: () => inject(ModalRouteService).openParam('overtime', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.overtime.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class OvertimePage {
  protected readonly PERM = PERM;
  protected readonly canDecide = canDecide;
  protected readonly canCancel = canCancel;
  protected readonly canEdit = canEditRequest;
  protected readonly split = splitMinutes;
  protected readonly pendingQueue = isPendingQueue();

  private readonly api = inject(OvertimeApi);
  private readonly store = injectDataTable<OvertimeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly overtimeRoute = injectModalHost().bind({
    param: 'overtime',
    open: (value: unknown) => {
      const ref = this.modalService.open(OvertimeFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected statusColor(status: LeaveRequestStatus): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'approved') return 'success';
    if (status === 'pending') return 'primary';
    if (status === 'rejected') return 'warning';
    return 'neutral';
  }

  protected approve(row: OvertimeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.overtime.approveTitle',
        // An amount books a payroll line; hours alone do not. Saying which of
        // the two is about to happen is the point of the confirmation.
        messageKey: row.amount
          ? 'factory.overtime.approveWithMoneyMessage'
          : 'factory.overtime.approveHoursOnlyMessage',
        color: 'success',
        confirmKey: 'factory.requests.approve',
        action: () =>
          this.api
            .approve(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.overtime.approved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected reject(row: OvertimeRow): void {
    const ref = this.modalService.open(
      RejectRequestModal,
      {
        data: {
          id: row._id,
          api: OvertimeApi,
          ruleKey: 'factory.overtime.rejectRule',
          rejectedToastKey: 'factory.overtime.rejected',
        },
      },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }

  protected cancel(row: OvertimeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.overtime.cancelTitle',
        // The booked line survives a cancellation — say so, or the money quietly
        // stays in a month somebody thinks they just emptied.
        messageKey: row.payrollInputId
          ? 'factory.overtime.cancelBookedMessage'
          : 'factory.overtime.cancelMessage',
        color: 'warning',
        confirmKey: 'factory.requests.cancel',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'pause',
          message: this.transloco.translate('factory.overtime.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: OvertimeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.overtime.deleteTitle',
        messageKey: 'factory.overtime.deleteMessage',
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
          message: this.transloco.translate('factory.overtime.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  /** 422 is silent globally, and these actions have no form to render it against. */
  private explain(error: unknown, fallbackKey: string): void {
    if (!(error instanceof ApiValidationError)) return;
    this.toaster.show({
      icon: 'circle-error',
      message: error.message || this.transloco.translate(fallbackKey),
      type: 'warning',
    });
  }
}
