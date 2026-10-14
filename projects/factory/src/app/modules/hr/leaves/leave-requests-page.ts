import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import { LeaveRequestsApi } from '../data-access/hr.api';
import {
  LeaveRequestRow,
  LeaveRequestStatus,
  canCancel,
  canDecide,
  canEditRequest,
} from '../data-access/hr.models';
import { LeaveRequestFormModal } from './leave-request-form-modal';
import { RejectRequestModal } from '../../../shared/requests/reject-request-modal';

/**
 * The approval queue and the full log share this component: `/hr/leave-requests`
 * lists everything, `/hr/leave-requests/pending` hits the dedicated endpoint.
 */
export const PENDING_ONLY = 'pendingOnly';

function isPendingQueue(): boolean {
  return !!inject(ActivatedRoute).snapshot.data[PENDING_ONLY];
}

/**
 * Leave requests (`/hr/leave-requests`) — asking for time off, and the decision.
 *
 * DECIDING IS A SEPARATE PERMISSION from editing. The clerk who fixes a typo in
 * a request is routinely not the manager who may grant it, so Approve and
 * Reject are gated on `leaveRequestsApprove` while Edit and Cancel are gated on
 * `leaveRequestsUpdate` — cancelling is not a decision about whether the leave
 * is owed.
 *
 * `numberOfDays` IS THE SERVER'S. It counts working days in the range, skipping
 * the employee's days off as recorded on the shift they held for each date, so a
 * Mon–Sun request can cost six days rather than seven. It is shown, never
 * computed here: this number is what the balance is charged, and letting the
 * client state it would let it state its own cost.
 *
 * A request is EDITABLE ONLY WHILE PENDING. Editing the dates of an approved
 * request would silently move days already charged to a balance and written onto
 * the attendance sheet — so the row offers Cancel instead, which leaves both
 * decisions visible.
 */
@Component({
  selector: 'app-leave-requests-page',
  templateUrl: './leave-requests-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<LeaveRequestRow>({
      fetch: (query) => {
        const api = inject(LeaveRequestsApi);
        // Same row shape either way — the queue is just a narrower endpoint.
        return isPendingQueue() ? api.pending(query) : api.list(query);
      },

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'leaveType', labelKey: 'factory.leaveBalances.fields.leaveType' },
        { key: 'dates', labelKey: 'factory.leaveRequests.fields.dates' },
        { key: 'numberOfDays', labelKey: 'factory.leaveRequests.fields.days' },
        { key: 'requestStatus', labelKey: 'factory.leaveRequests.fields.status' },
        { key: 'reason', labelKey: 'factory.leaveRequests.fields.reason', hideable: true },
        { key: 'decidedAt', labelKey: 'factory.leaveRequests.fields.decidedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.leaveRequests.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['employeeId', 'leaveTypeId', 'requestStatus', 'year'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.leaveRequests.emptyTitle',
          descriptionKey: 'factory.leaveRequests.emptyHint',
          actions: [
            {
              labelKey: 'factory.leaveRequests.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.leaveRequestsCreate,
              run: () => inject(ModalRouteService).openParam('request', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.leaveRequests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class LeaveRequestsPage {
  protected readonly PERM = PERM;
  protected readonly canDecide = canDecide;
  protected readonly canCancel = canCancel;
  protected readonly canEdit = canEditRequest;
  protected readonly pendingQueue = isPendingQueue();

  private readonly api = inject(LeaveRequestsApi);
  private readonly store = injectDataTable<LeaveRequestRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly requestRoute = injectModalHost().bind({
    param: 'request',
    open: (value: unknown) => {
      const ref = this.modalService.open(LeaveRequestFormModal, { data: { value } }, 'top');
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

  /**
   * Grant it.
   *
   * Beyond the status this charges the balance AND writes an `on_leave` day onto
   * the attendance sheet for each working day — so the confirmation says so.
   * Days that already carry an attendance record are left alone: a clerk may
   * have marked them deliberately.
   */
  protected approve(row: LeaveRequestRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.leaveRequests.approveTitle',
        messageKey: 'factory.leaveRequests.approveMessage',
        color: 'success',
        confirmKey: 'factory.leaveRequests.approve',
        action: () =>
          this.api
            .approve(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.leaveRequests.approved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected reject(row: LeaveRequestRow): void {
    const ref = this.modalService.open(
      RejectRequestModal,
      {
        data: {
          id: row._id,
          api: LeaveRequestsApi,
          ruleKey: 'factory.leaveRequests.rejectRule',
          rejectedToastKey: 'factory.leaveRequests.rejected',
        },
      },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((done) => {
      if (done) this.store.revalidate();
    });
  }

  /**
   * Withdraw it — allowed on a pending OR approved request, because plans change.
   *
   * The attendance days an approved request already wrote are NOT removed: by
   * then the sheet may have been corrected by hand, and silently undoing that is
   * worse than leaving a day to fix. The confirmation says so.
   */
  protected cancel(row: LeaveRequestRow): void {
    const approved = row.requestStatus === 'approved';
    void this.confirm
      .ask({
        titleKey: 'factory.leaveRequests.cancelTitle',
        messageKey: approved
          ? 'factory.leaveRequests.cancelApprovedMessage'
          : 'factory.leaveRequests.cancelMessage',
        color: 'warning',
        confirmKey: 'factory.leaveRequests.cancel',
        action: () =>
          this.api
            .cancel(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'pause',
          message: this.transloco.translate('factory.leaveRequests.cancelled'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: LeaveRequestRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.leaveRequests.deleteTitle',
        messageKey: 'factory.leaveRequests.deleteMessage',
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
          message: this.transloco.translate('factory.leaveRequests.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  /**
   * 422 is silent globally and these actions have no form to render it against,
   * so a refusal is explained here or not at all. The server's own message is
   * already translated, so it wins over the generic fallback.
   */
  private explain(error: unknown, fallbackKey: string): void {
    if (!(error instanceof ApiValidationError)) return;
    this.toaster.show({
      icon: 'circle-error',
      message: error.message || this.transloco.translate(fallbackKey),
      type: 'warning',
    });
  }
}
