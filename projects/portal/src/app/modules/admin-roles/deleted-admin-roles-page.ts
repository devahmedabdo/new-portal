import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { forkJoin, map } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { AdminRolesApi } from '../admins/data-access/admins.api';
import { AdminRoleRow } from '../admins/data-access/admins.models';

/**
 * Deleted operator roles (`/admin-roles/deleted`) — the restore queue.
 *
 * A role is soft-deleted: it leaves the list, and the record stays. That
 * matters more here than for most entities, because a role is what a set of
 * permissions IS — deleted by mistake, rebuilding it means remembering which
 * twenty boxes were ticked. Restoring brings back exactly what was there.
 *
 * The rows are narrowed to `status === 'deleted'` on the way in, as the deleted
 * tenants screen does: `GET /admin-roles/deleted` is supposed to return only
 * those, and when it does the filter is a no-op — but a live role listed under
 * a "restore" heading would be actively misleading.
 */
@Component({
  selector: 'app-deleted-admin-roles-page',
  templateUrl: './deleted-admin-roles-page.html',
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
    provideDataTable<AdminRoleRow>({
      fetch: (query) =>
        inject(AdminRolesApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'portal.adminRoles.fields.name', fixed: true },
        { key: 'permissions', labelKey: 'portal.adminRoles.fields.permissions' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'portal.adminRoles.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.adminRoles.searchPlaceholder' },

      bulkActions: {
        actions: [
          {
            id: 'restore',
            labelKey: 'common.restore',
            icon: 'reload',
            perm: PERM.adminRolesRestore,
          },
          {
            id: 'purge',
            labelKey: 'common.deleteForever',
            icon: 'delete',
            danger: true,
            perm: PERM.adminRolesHardDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(AdminRolesApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<AdminRoleRow>();
          const purging = action.id === 'purge';

          void confirm
            .ask({
              titleKey: purging ? 'portal.adminRoles.purgeTitle' : 'portal.adminRoles.restoreTitle',
              messageKey: purging ? 'portal.adminRoles.purgeMessage' : 'portal.adminRoles.restoreMessage',
              color: purging ? 'error' : 'success',
              confirmKey: purging ? 'common.deleteForever' : 'common.restore',
              // No bulk endpoint on either side — one call per row, held
              // together so the dialog waits on all of them and stays open on
              // the one that refused.
              action: () =>
                forkJoin(
                  rows.map((row) =>
                    purging ? api.hardDelete(row._id) : api.restore(row._id),
                  ),
                ),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: purging ? 'delete' : 'reload',
                message: transloco.translate(purging ? 'portal.adminRoles.purged' : 'portal.adminRoles.restored'),
                type: purging ? 'error' : 'success',
              });
              store.revalidate();
            });
        },
      },


      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.adminRoles.noDeletedTitle',
          descriptionKey: 'portal.adminRoles.noDeletedHint',
        },
        filtered: {
          titleKey: 'portal.adminRoles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedAdminRolesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(AdminRolesApi);
  private readonly store = injectDataTable<AdminRoleRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);

  /**
   * Gone for good. Offered here and nowhere else: a row is soft-deleted from
   * its own list, and this is where somebody decides it is never coming back —
   * which is also the only way the code it holds is freed.
   */
  protected purge(row: { _id: string }): void {
    void this.confirm
      .ask({
        titleKey: 'portal.adminRoles.purgeTitle',
        messageKey: 'portal.adminRoles.purgeMessage',
        color: 'error',
        confirmKey: 'common.deleteForever',
        action: () => this.api.hardDelete(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.adminRoles.purged'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  protected restore(row: AdminRoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.adminRoles.restoreTitle',
        messageKey: 'portal.adminRoles.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('portal.adminRoles.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
