import { DecimalPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { map } from 'rxjs';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Btn, TooltipDirective } from '@space/ui';
import { DataTable, provideDataTable, Toolbar } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { injectRestoreAction } from '../../../shared/deleted-records/restore-action';
import { AdvancesApi } from '../data-access/hr.api';
import { AdvanceRow } from '../data-access/hr.models';

/**
 * The restore queue for this module.
 *
 * An advance has a code but no name, and its schedule is what identifies it.
 */
@Component({
  selector: 'app-deleted-advances-page',
  templateUrl: './deleted-advances-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DecimalPipe,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
  ],
  providers: [
    provideDataTable<AdvanceRow>({
      fetch: (query) =>
        inject(AdvancesApi)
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
        { key: 'amount', labelKey: 'factory.advances.fields.amount' },
        { key: 'remainingAmount', labelKey: 'factory.advances.fields.remaining' },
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
export class DeletedAdvancesPage {
  protected readonly PERM = PERM;

  protected readonly restore = injectRestoreAction<AdvanceRow>({
    api: AdvancesApi,
    restoredToastKey: 'factory.advances.restored',
  });
}
