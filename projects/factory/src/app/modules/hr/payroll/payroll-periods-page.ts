import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { Router, RouterLink } from '@angular/router';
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
  SaControl,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { JournalEntryModal } from '../../accounting/journal/journal-entry-modal';
import { PayrollPeriodsApi } from '../data-access/hr.api';
import {
  PayrollPeriodRow,
  PayrollPeriodStatus,
  canApprovePeriod,
  canCancelPeriod,
  canPayPeriod,
  canProcess,
  isPayrollLocked,
} from '../data-access/hr.models';
import { PayrollPeriodFormModal } from './payroll-period-form-modal';

/**
 * Payroll periods (`/hr/payroll`) — a run is one month, and everything computed
 * for it.
 *
 * ```
 * draft ──process──▶ processing ──approve──▶ approved ──pay──▶ paid
 *   │                    │
 *   └────── cancel ──────┘
 * ```
 *
 * EACH STEP IS A SEPARATE ACT OF AUTHORITY with its own permission, because
 * whoever computes a payroll is rarely whoever signs it off or releases the
 * money. The row shows only the step the run is actually at, gated on the code
 * for that step alone.
 *
 * APPROVAL IS THE POINT OF NO RETURN. Until then a run is provisional and can be
 * re-processed freely — the lines are replaced wholesale, not merged. At
 * approval the advance instalments the lines charged start counting as
 * recovered, which is why cancelling stops being possible: it would un-recover
 * money people have already been paid against.
 */
@Component({
  selector: 'app-payroll-periods-page',
  templateUrl: './payroll-periods-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    DecimalPipe,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    SaControl,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<PayrollPeriodRow>({
      fetch: (query) => inject(PayrollPeriodsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'factory.common.fields.name', fixed: true },
        { key: 'month', labelKey: 'factory.payrollPeriods.fields.month' },
        { key: 'payrollStatus', labelKey: 'common.status' },
        { key: 'employeeCount', labelKey: 'factory.payrollPeriods.fields.employees' },
        { key: 'totalGross', labelKey: 'factory.payrollPeriods.fields.gross' },
        { key: 'totalNet', labelKey: 'factory.payrollPeriods.fields.net' },
        { key: 'basis', labelKey: 'factory.payrollPeriods.fields.basis', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.payrollPeriods.searchPlaceholder' },
      filter: { active: true, columns: ['year', 'payrollStatus'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.payrollPeriods.emptyTitle',
          descriptionKey: 'factory.payrollPeriods.emptyHint',
          actions: [
            {
              labelKey: 'factory.payrollPeriods.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.payrollPeriodsCreate,
              run: () => inject(ModalRouteService).openParam('period', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.payrollPeriods.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PayrollPeriodsPage {
  protected readonly PERM = PERM;
  protected readonly canProcess = canProcess;
  protected readonly canApprove = canApprovePeriod;
  protected readonly canPay = canPayPeriod;
  protected readonly canCancel = canCancelPeriod;
  protected readonly locked = isPayrollLocked;

  private readonly api = inject(PayrollPeriodsApi);
  private readonly store = injectDataTable<PayrollPeriodRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly periodRoute = injectModalHost().bind({
    param: 'period',
    open: (value: unknown) => {
      const ref = this.modalService.open(PayrollPeriodFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * The voucher a run produced.
   *
   * Opened as a modal rather than navigated to: the person checking what the
   * approval booked is in the middle of a payroll list, and sending them to
   * another screen loses their place for a glance.
   */
  protected openEntry(id: ObjectId): void {
    this.modalService.open(JournalEntryModal, { data: { id } }, 'top');
  }

  protected statusColor(
    status: PayrollPeriodStatus,
  ): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'paid') return 'success';
    if (status === 'approved') return 'primary';
    if (status === 'processing') return 'warning';
    return 'neutral';
  }

  protected openLines(row: PayrollPeriodRow): void {
    void this.router.navigate(['/hr/payroll', row._id]);
  }

  /** Compute the run. Safe to repeat — the lines are replaced, not merged. */
  protected process(row: PayrollPeriodRow): void {
    this.run(
      row,
      'factory.payrollPeriods.processTitle',
      row.payrollStatus === 'processing'
        ? 'factory.payrollPeriods.reprocessMessage'
        : 'factory.payrollPeriods.processMessage',
      'primary',
      () => this.api.process(row._id),
      'factory.payrollPeriods.processed',
    );
  }

  /**
   * Sign it off — the step that commits the advance instalments, and the last
   * one that can still be undone by anything short of a correction.
   */
  protected approve(row: PayrollPeriodRow): void {
    this.run(
      row,
      'factory.payrollPeriods.approveTitle',
      'factory.payrollPeriods.approveMessage',
      'success',
      () => this.api.approve(row._id),
      'factory.payrollPeriods.approved',
    );
  }

  protected pay(row: PayrollPeriodRow): void {
    this.run(
      row,
      'factory.payrollPeriods.payTitle',
      'factory.payrollPeriods.payMessage',
      'success',
      () => this.api.pay(row._id),
      'factory.payrollPeriods.paid',
    );
  }

  protected cancel(row: PayrollPeriodRow): void {
    this.run(
      row,
      'factory.payrollPeriods.cancelTitle',
      'factory.payrollPeriods.cancelMessage',
      'warning',
      () => this.api.cancel(row._id),
      'factory.payrollPeriods.cancelled',
    );
  }

  protected remove(row: PayrollPeriodRow): void {
    this.run(
      row,
      'factory.payrollPeriods.deleteTitle',
      'factory.payrollPeriods.deleteMessage',
      'error',
      () => this.api.remove(row._id),
      'factory.payrollPeriods.deleted',
    );
  }

  /**
   * Every lifecycle step is confirm → call → toast → reload, and each refusal is
   * a 422 the shared interceptor leaves silent. Wrapping them once keeps the
   * five paths from drifting apart on the part that matters — saying why the
   * server said no.
   */
  private run(
    row: PayrollPeriodRow,
    titleKey: string,
    messageKey: string,
    color: 'primary' | 'success' | 'warning' | 'error',
    call: () => Observable<unknown>,
    doneKey: string,
  ): void {
    void this.confirm.ask({ titleKey, messageKey, color,
        action: () =>
          call()
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate(doneKey),
          type: color === 'error' ? 'error' : 'success',
        });
        this.store.revalidate();
      });
  }
}
