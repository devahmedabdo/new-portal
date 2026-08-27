import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select, ToastService, TooltipDirective } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { UsersApi } from './data-access/users.api';
import { UserRow, userRole } from './data-access/users.models';
import { UserFormModal } from './user-form-modal';
import { UserBranchesModal } from './user-branches-modal';

/**
 * Users (`/users`) — API guide section 7.1.
 *
 * Deletes go through the BULK endpoint (`DELETE /users/bulk`), which takes the
 * selected ids in one request rather than fanning out. System users come back
 * with `isSystem: true` and are excluded from the selection before sending.
 */
@Component({
  selector: 'app-users-page',
  templateUrl: './users-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.users.title', link: ['/users'] }]),
    provideDataTable<UserRow>({
      fetch: (query) => inject(UsersApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.users.fields.name', fixed: true },
        { key: 'username', labelKey: 'lis.users.fields.username' },
        { key: 'role', labelKey: 'lis.users.fields.role', hideable: true },
        { key: 'lastLoginAt', labelKey: 'lis.users.fields.lastLogin', hideable: true },
        { key: 'status', labelKey: 'common.status' },
        { key: 'branches', labelKey: 'lis.branches.title', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.users.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },
      export: { path: UsersApi.PATH, title: 'lis.users.title' },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.usersDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(UsersApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<UserRow>();
          const destroyRef = inject(DestroyRef);

          // System users are locked server-side; drop them before asking.
          const ids = rows.filter((row) => !row.isSystem).map((row) => row._id);
          if (ids.length === 0) {
            toaster.show({
              icon: 'circle-warning',
              message: transloco.translate('lis.users.noneDeletable'),
              type: 'warning',
            });
            return;
          }

          void confirm
            .ask({
              titleKey: 'lis.users.deleteTitle',
              messageKey: 'lis.users.deleteMessage',
              color: 'error',
              action: () => api.removeMany(ids),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.users.deleted'),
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
          titleKey: 'lis.users.emptyTitle',
          descriptionKey: 'lis.users.emptyHint',
          actions: [
            {
              labelKey: 'lis.users.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.usersCreate,
              run: () =>
                inject(ModalService).open(UserFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.users.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class UsersPage {
  protected readonly PERM = PERM;
  protected readonly role = userRole;

  private readonly modalService = inject(ModalService);
  private readonly store = injectDataTable<UserRow>();
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Branch scope is its own action because it is its own endpoint: `PATCH
   * /users/:id` strips `branchIds`, so visibility is never changed as a side
   * effect of editing a name or a role.
   */
  protected editBranches(row: UserRow): void {
    const ref = this.modalService.open(
      UserBranchesModal,
      { data: { userId: row._id, username: row.username } },
      'center',
    );
    ref.closed
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  /** Deep-linkable create/edit modal: `?user=new` or `?user=<id>`. */
  protected readonly userRoute = injectModalHost().bind({
    param: 'user',
    open: (value: unknown) =>
      this.modalService.open(UserFormModal, { data: { value } }, 'top'),
  });
}
