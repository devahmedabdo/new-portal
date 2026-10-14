import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Badge, Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { DeductionsApi } from '../data-access/hr.api';
import { DeductionRow } from '../data-access/hr.models';

/**
 * The restore queue for this module.
 *
 * A deduction has a code but no name, and whether it recurs is what
 * distinguishes two rows with the same amount.
 */
@Component({
  selector: 'app-deleted-deductions-page',
  templateUrl: './deleted-deductions-page.html',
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
    provideDataTable<DeductionRow>({
      fetch: (query) =>
        inject(DeductionsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'employee', labelKey: 'factory.hr.fields.employee' },
        { key: 'kind', labelKey: 'factory.deductions.fields.kind' },
        { key: 'amount', labelKey: 'factory.deductions.fields.amount' },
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
export class DeletedDeductionsPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<DeductionRow>({
    api: DeductionsApi,
    restoredToastKey: 'factory.deductions.restored',
  });
}
