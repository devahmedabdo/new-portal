import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Badge, Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { PayrollInputsApi } from '../data-access/hr.api';
import { PayrollInputRow } from '../data-access/hr.models';

/**
 * The restore queue for this module.
 *
 * A payroll input has neither a code nor a name — the employee, the month
 * and the type are what identify one.
 */
@Component({
  selector: 'app-deleted-payroll-inputs-page',
  templateUrl: './deleted-payroll-inputs-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DecimalPipe,
    Toolbar,
    DataTable,
    Badge,
    Btn,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    provideDataTable<PayrollInputRow>({
      fetch: (query) =>
        inject(PayrollInputsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'employee', labelKey: 'factory.hr.fields.employee', fixed: true },
        { key: 'period', labelKey: 'factory.payrollInputs.fields.period' },
        { key: 'type', labelKey: 'factory.payrollInputs.fields.type' },
        { key: 'amount', labelKey: 'factory.payrollInputs.fields.amount' },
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
export class DeletedPayrollInputsPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<PayrollInputRow>({
    api: PayrollInputsApi,
    restoredToastKey: 'factory.payrollInputs.restored',
  });
}
