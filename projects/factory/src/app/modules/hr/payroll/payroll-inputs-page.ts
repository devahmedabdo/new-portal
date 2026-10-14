import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ListQuery } from '@space/core-http';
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
import { PayrollInputsApi } from '../data-access/hr.api';
import { PayrollInputRow, PayrollInputTypeInfo } from '../data-access/hr.models';
import { PayrollInputFormModal } from './payroll-input-form-modal';

/** `YYYY-MM` for the current month — inputs are read a month at a time. */
export function currentPeriod(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

function withPeriod(query: ListQuery): ListQuery {
  if (query.columns?.['period']) return query;
  return { ...query, columns: { ...query.columns, period: currentPeriod() } };
}

/**
 * Payroll inputs (`/hr/payroll-inputs`) — what has to be added to or taken off
 * someone's pay for a month.
 *
 * THE AMOUNT IS ALWAYS POSITIVE; the sign lives in `direction`, which the server
 * derives from the type and stores at write time. So this screen renders the
 * sign from the direction rather than from the number, and never shows a
 * negative amount — a deduction entered as −500 is refused rather than quietly
 * becoming an earning.
 *
 * Several lines per employee per month is normal and deliberate: three bonuses
 * are three rows, each with its own reason, because merging them would destroy
 * exactly the detail an employee asks about when they query their payslip.
 */
@Component({
  selector: 'app-payroll-inputs-page',
  templateUrl: './payroll-inputs-page.html',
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
    provideDataTable<PayrollInputRow>({
      fetch: (query) => inject(PayrollInputsApi).list(withPeriod(query)),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'period', labelKey: 'factory.payrollInputs.fields.period' },
        { key: 'type', labelKey: 'factory.payrollInputs.fields.type' },
        { key: 'amount', labelKey: 'factory.payrollInputs.fields.amount' },
        { key: 'reason', labelKey: 'factory.leaveRequests.fields.reason', hideable: true },
        { key: 'reference', labelKey: 'factory.payrollInputs.fields.reference', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.payrollInputs.searchPlaceholder' },
      filter: { active: true, columns: ['employeeId', 'period', 'type', 'direction'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.payrollInputs.emptyTitle',
          descriptionKey: 'factory.payrollInputs.emptyHint',
          actions: [
            {
              labelKey: 'factory.payrollInputs.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.payrollInputsCreate,
              run: () => inject(ModalRouteService).openParam('input', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.payrollInputs.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PayrollInputsPage {
  protected readonly PERM = PERM;
  protected readonly types = signal<PayrollInputTypeInfo[]>([]);

  private readonly api = inject(PayrollInputsApi);
  private readonly store = injectDataTable<PayrollInputRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly inputRoute = injectModalHost().bind({
    param: 'input',
    open: (value: unknown) => {
      const ref = this.modalService.open(PayrollInputFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .types()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((types) => this.types.set(types));
  }

  protected remove(row: PayrollInputRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.payrollInputs.deleteTitle',
        messageKey: 'factory.payrollInputs.deleteMessage',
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
          message: this.transloco.translate('factory.payrollInputs.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
