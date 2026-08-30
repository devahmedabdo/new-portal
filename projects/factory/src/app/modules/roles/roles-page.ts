import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space-ui/modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { RolesApi } from '../users/data-access/users.api';
import { ErpRoleRow } from '../users/data-access/users.models';
import { RoleFormModal } from './role-form-modal';

/**
 * Roles & permissions (`/roles`).
 *
 * The permission count is the useful column: it is what actually separates one
 * role from another.
 *
 * Deleting is guarded twice. The server refuses while anyone still holds the
 * role — orphaning a user's `roleId` would leave them signed in with zero
 * permissions and no way to fix it — and this page asks `GET /users?roleId=…`
 * first so it can say WHO is in the way and offer to open that filtered list,
 * which is far more useful than relaying `Cannot delete resource because
 * dependent records exist`.
 */
@Component({
  selector: 'app-roles-page',
  templateUrl: './roles-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ErpRoleRow>({
      fetch: (query) => inject(RolesApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'factory.roles.fields.name', fixed: true },
        { key: 'permissions', labelKey: 'factory.roles.fields.permissions' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `name.ar` and `name.en` server-side.
      search: { placeholder: 'factory.roles.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.roles.emptyTitle',
          descriptionKey: 'factory.roles.emptyHint',
          actions: [
            {
              labelKey: 'factory.roles.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.rolesCreate,
              // Sets `?role=new` rather than opening the dialog directly, so
              // the modal host below handles it — and the save lands on a list
              // that actually refetches. Opening it here would leave the empty
              // state on screen after the first role was created.
              run: () => inject(ModalRouteService).openParam('role', 'new'),
            },
          ],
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
export class RolesPage {
  protected readonly PERM = PERM;

  private readonly api = inject(RolesApi);
  private readonly store = injectDataTable<ErpRoleRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?role=new` or `?role=<id>`. */
  protected readonly roleRoute = injectModalHost().bind({
    param: 'role',
    open: (value: unknown) => {
      const ref = this.modalService.open(RoleFormModal, { data: { value } }, 'top');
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

  /**
   * Ask who holds the role before offering to delete it. A role with holders
   * cannot be deleted at all, so the only useful next step is showing them —
   * `f.roleId` is the users list's own filter param.
   */
  protected remove(row: ErpRoleRow): void {
    this.api
      .holderCount(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (holders) => (holders > 0 ? this.showHolders(row) : this.confirmDelete(row)),
        // The count is an optimisation, not a gate: if it fails, fall through
        // to the delete and let the server's refusal be the answer.
        error: () => this.confirmDelete(row),
      });
  }

  private showHolders(row: ErpRoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.roles.inUseTitle',
        messageKey: 'factory.roles.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.roles.viewHolders',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/users'], { queryParams: { 'f.roleId': row._id } });
      });
  }

  private confirmDelete(row: ErpRoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.roles.deleteTitle',
        messageKey: 'factory.roles.deleteMessage',
        color: 'error',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .remove(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'delete',
              message: this.transloco.translate('factory.roles.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
