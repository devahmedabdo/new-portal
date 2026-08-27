import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, PageTitle, provideBreadcrumb, ToastService } from '@space-ui/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { RolesApi } from '../users/data-access/users.api';
import { RoleRow } from '../users/data-access/users.models';
import { RoleFormModal } from './role-form-modal';

/**
 * Roles (`/roles`) — API guide section 7.2.
 *
 * The permission count is the useful column: it is what actually separates one
 * role from another. System roles come back with `isSystem: true` and cannot
 * be edited or deleted.
 */
@Component({
  selector: 'app-roles-page',
  templateUrl: './roles-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Breadcrumb,
    PageTitle,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.roles.title', link: ['/roles'] }]),
    provideDataTable<RoleRow>({
      fetch: (query) => inject(RolesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.roles.fields.name', fixed: true },
        { key: 'permissions', labelKey: 'lis.roles.fields.permissions' },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.roles.searchPlaceholder' },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.rolesDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(RolesApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<RoleRow>();
        
          const ids = rows.filter((row) => !row.isSystem).map((row) => row._id);
          if (ids.length === 0) {
            toaster.show({
              icon: 'circle-warning',
              message: transloco.translate('lis.roles.noneDeletable'),
              type: 'warning',
            });
            return;
          }

          void confirm
            .ask({
              titleKey: 'lis.roles.deleteTitle',
              messageKey: 'lis.roles.deleteMessage',
              color: 'error',
              action: () => api.removeMany(ids),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.roles.deleted'),
                type: 'error',
                header: transloco.translate('common.deleted'),
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.roles.emptyTitle',
          descriptionKey: 'lis.roles.emptyHint',
          actions: [
            {
              labelKey: 'lis.roles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.rolesCreate,
              run: () =>
                inject(ModalService).open(RoleFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.roles.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class RolesPage {
  protected readonly PERM = PERM;

  private readonly modalService = inject(ModalService);

  protected readonly roleRoute = injectModalHost().bind({
    param: 'role',
    open: (value: unknown) =>
      this.modalService.open(RoleFormModal, { data: { value } }, 'top'),
  });
}
