import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { AdminRolesApi } from '../admins/data-access/admins.api';
import { AdminRoleRow } from '../admins/data-access/admins.models';
import { AdminRoleFormModal } from './admin-role-form-modal';

/**
 * Operator roles (`/admin-roles`).
 *
 * The permission count is the useful column: it is what actually separates one
 * role from another. A role still assigned to somebody cannot be deleted - the
 * server refuses, because orphaning an operator's roleId would leave them
 * authenticated with zero permissions and no way to fix it from the UI.
 */
@Component({
  selector: 'app-admin-roles-page',
  templateUrl: './admin-roles-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AdminRoleRow>({
      fetch: (query) => inject(AdminRolesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.adminRoles.fields.name', fixed: true },
        { key: 'permissions', labelKey: 'portal.adminRoles.fields.permissions' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.adminRoles.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.adminRoles.emptyTitle',
          descriptionKey: 'portal.adminRoles.emptyHint',
          actions: [
            {
              labelKey: 'portal.adminRoles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.adminRolesCreate,
              run: () =>
                inject(ModalService).open(AdminRoleFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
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
export class AdminRolesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(AdminRolesApi);
  private readonly store = injectDataTable<AdminRoleRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly roleRoute = injectModalHost().bind({
    param: 'role',
    open: (value: unknown) => {
      const ref = this.modalService.open(AdminRoleFormModal, { data: { value } }, 'top');
      // The modal resolves `true` only when a save landed, so a cancelled
      // dialog costs no refetch.
      ref.closed
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe((saved) => {
          if (saved) this.store.revalidate();
        });
      return ref;
    },
  });

  protected remove(row: AdminRoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.adminRoles.deleteTitle',
        messageKey: 'portal.adminRoles.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.adminRoles.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
