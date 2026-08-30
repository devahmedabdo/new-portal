import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService } from '@space-ui/modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { RolesApi } from '../users/data-access/users.api';
import { ErpRoleRow } from '../users/data-access/users.models';

/**
 * Deleted roles (`/roles/deleted`) — the restore queue.
 *
 * A role can only reach this list once nobody holds it, so restoring one never
 * resurrects a permission somebody is currently signed in with. As everywhere
 * else in the ERP, the delete was soft and nothing was destroyed.
 *
 * The rows are narrowed to `status === 'deleted'` on the way in — the endpoint
 * should return only those, and when it does the filter is a no-op.
 */
@Component({
  selector: 'app-deleted-roles-page',
  templateUrl: './deleted-roles-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    provideDataTable<ErpRoleRow>({
      fetch: (query) =>
        inject(RolesApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'factory.roles.fields.name', fixed: true },
        { key: 'permissions', labelKey: 'factory.roles.fields.permissions' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'factory.roles.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.roles.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.roles.noDeletedTitle',
          descriptionKey: 'factory.roles.noDeletedHint',
        },
        filtered: {
          titleKey: 'factory.roles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedRolesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(RolesApi);
  private readonly store = injectDataTable<ErpRoleRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected restore(row: ErpRoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.roles.restoreTitle',
        messageKey: 'factory.roles.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .restore(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'reload',
              message: this.transloco.translate('factory.roles.restored'),
              type: 'success',
            });
            this.store.revalidate();
          });
      });
  }
}
