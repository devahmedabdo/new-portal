import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { AdminsApi } from './data-access/admins.api';
import { adminRole, AdminUserRow } from './data-access/admins.models';
import { AdminFormModal } from './admin-form-modal';
import { SetPasswordModal } from './set-password-modal';

/**
 * Platform operators (`/admins`) - the people who manage the labs.
 *
 * One id per write, like everywhere else on the admin API, so each row carries
 * its own actions instead of a bulk menu. System operators (the seeded
 * super-admin) come back with `isSystem: true` and are locked server-side.
 */
@Component({
  selector: 'app-admins-page',
  templateUrl: './admins-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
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
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AdminUserRow>({
      fetch: (query) => inject(AdminsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'portal.admins.fields.name', fixed: true },
        { key: 'username', labelKey: 'portal.admins.fields.username' },
        { key: 'role', labelKey: 'portal.admins.fields.role' },
        { key: 'lastLoginAt', labelKey: 'portal.admins.fields.lastLogin', hideable: true },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.admins.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.admins.emptyTitle',
          descriptionKey: 'portal.admins.emptyHint',
          actions: [
            {
              labelKey: 'portal.admins.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.adminsCreate,
              run: () =>
                inject(ModalService).open(AdminFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'portal.admins.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class AdminsPage {
  protected readonly PERM = PERM;
  protected readonly role = adminRole;

  private readonly api = inject(AdminsApi);
  private readonly store = injectDataTable<AdminUserRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?admin=new` or `?admin=<id>`. */
  protected readonly adminRoute = injectModalHost().bind({
    param: 'admin',
    open: (value: unknown) => {
      const ref = this.modalService.open(AdminFormModal, { data: { value } }, 'top');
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

  protected setPassword(row: AdminUserRow): void {
    this.modalService.open(
      SetPasswordModal,
      { data: { adminId: row._id, username: row.username } },
      'center',
    );
  }

  protected remove(row: AdminUserRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.admins.deleteTitle',
        messageKey: 'portal.admins.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('portal.admins.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
