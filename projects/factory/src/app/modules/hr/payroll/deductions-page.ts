import { DatePipe, DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable } from 'rxjs';
import { RouterLink } from '@angular/router';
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

import { PERM } from '../../../core/permissions/perm-keys';
import { DeductionsApi } from '../data-access/hr.api';
import { DeductionRow, DeductionStatus } from '../data-access/hr.models';
import { DeductionFormModal } from './deduction-form-modal';

/**
 * Standing deductions (`/hr/deductions`) — money withheld from pay, once or
 * every month until told to stop.
 *
 * WHEN TO USE THIS RATHER THAN A PAYROLL INPUT: anything recurring belongs here,
 * and so does a one-off entered ahead of the month it belongs to. A one-off for
 * *this* month, entered now, is simpler as a payroll input. Both are summed into
 * the same figure on the payslip, so nothing is lost either way — the rule of
 * thumb is whether a clerk would otherwise re-type it every month.
 *
 * EDITING AFFECTS FUTURE RUNS ONLY. Payslips already committed keep the figure
 * they were computed with; they are frozen.
 */
@Component({
  selector: 'app-deductions-page',
  templateUrl: './deductions-page.html',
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
    SaControl,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DeductionRow>({
      fetch: (query) => inject(DeductionsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'kind', labelKey: 'factory.deductions.fields.kind' },
        { key: 'amount', labelKey: 'factory.deductions.fields.amount' },
        { key: 'window', labelKey: 'factory.deductions.fields.window' },
        { key: 'deductionStatus', labelKey: 'common.status' },
        { key: 'date', labelKey: 'factory.advances.fields.date', hideable: true },
        { key: 'reason', labelKey: 'factory.leaveRequests.fields.reason', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.deductions.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['employeeId', 'kind', 'deductionStatus', 'recurring', 'startPeriod'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deductions.emptyTitle',
          descriptionKey: 'factory.deductions.emptyHint',
          actions: [
            {
              labelKey: 'factory.deductions.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.deductionsCreate,
              run: () => inject(ModalRouteService).openParam('deduction', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.deductions.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeductionsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(DeductionsApi);
  private readonly store = injectDataTable<DeductionRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly deductionRoute = injectModalHost().bind({
    param: 'deduction',
    open: (value: unknown) => {
      const ref = this.modalService.open(DeductionFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected statusColor(status: DeductionStatus): 'success' | 'primary' | 'warning' | 'neutral' {
    if (status === 'completed') return 'success';
    if (status === 'active') return 'primary';
    if (status === 'suspended') return 'warning';
    return 'neutral';
  }

  protected suspend(row: DeductionRow): void {
    this.act(
      'factory.deductions.suspendTitle',
      'factory.deductions.suspendMessage',
      'warning',
      () => this.api.suspend(row._id),
      'factory.deductions.suspended',
    );
  }

  protected resume(row: DeductionRow): void {
    this.act(
      'factory.deductions.resumeTitle',
      'factory.deductions.resumeMessage',
      'success',
      () => this.api.resume(row._id),
      'factory.deductions.resumed',
    );
  }

  protected cancel(row: DeductionRow): void {
    this.act(
      'factory.deductions.cancelTitle',
      'factory.deductions.cancelMessage',
      'warning',
      () => this.api.cancel(row._id),
      'factory.deductions.cancelled',
    );
  }

  protected remove(row: DeductionRow): void {
    this.act(
      'factory.deductions.deleteTitle',
      'factory.deductions.deleteMessage',
      'error',
      () => this.api.remove(row._id),
      'factory.deductions.deleted',
    );
  }

  private act(
    titleKey: string,
    messageKey: string,
    color: 'success' | 'warning' | 'error',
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
          icon: color === 'error' ? 'delete' : 'check-mark',
          message: this.transloco.translate(doneKey),
          type: color === 'error' ? 'error' : 'success',
        });
        this.store.revalidate();
      });
  }
}
