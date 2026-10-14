import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
  Btn,
  Option,
  Icon,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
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
import { UsersApi } from './data-access/users.api';
import { erpRole, ErpUserRow } from './data-access/users.models';
import { UserFormModal } from './user-form-modal';
import { SetPasswordModal } from './set-password-modal';

/**
 * Factory staff (`/users`) — the people who sign into the ERP.
 *
 * One id per write: the ERP has no bulk endpoints, so each row carries its own
 * actions instead of a bulk menu. The account created on first boot comes back
 * with `isSystem: true` and is locked server-side, so its edit and delete
 * controls are disabled here rather than left to fail with
 * `This is a system record and cannot be modified or deleted`.
 *
 * The `roleId` filter is the one worth having: it answers "who holds this role"
 * before somebody tries to delete that role.
 */
@Component({
  selector: 'app-users-page',
  templateUrl: './users-page.html',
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
    Icon,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ErpUserRow>({
      fetch: (query) => inject(UsersApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'factory.users.fields.name', fixed: true },
        { key: 'username', labelKey: 'factory.users.fields.username' },
        { key: 'role', labelKey: 'factory.users.fields.role' },
        {
          key: 'employee',
          labelKey: 'factory.users.fields.employee',
          hideable: true,
        },
        {
          key: 'phone',
          labelKey: 'factory.users.fields.phone',
          hideable: true,
        },
        {
          key: 'lastLoginAt',
          labelKey: 'factory.users.fields.lastLogin',
          hideable: true,
        },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `username`, `name.ar`, `name.en` and `phone` server-side.
      search: { placeholder: 'factory.users.searchPlaceholder' },
      // Only these two are honoured; any other filter is silently ignored.
      filter: { active: true, columns: ['status', 'roleId'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.users.emptyTitle',
          descriptionKey: 'factory.users.emptyHint',
          actions: [
            {
              labelKey: 'factory.users.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.usersCreate,
              // Sets `?user=new` rather than opening the dialog directly, so
              // the modal host below handles it — and the save lands on a list
              // that actually refetches. Opening it here would leave the empty
              // state on screen after the first user was created.
              run: () => inject(ModalRouteService).openParam('user', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.users.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class UsersPage {
  protected readonly PERM = PERM;
  protected readonly role = erpRole;

  private readonly api = inject(UsersApi);
  private readonly store = injectDataTable<ErpUserRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?user=new` or `?user=<id>`. */
  protected readonly userRoute = injectModalHost().bind({
    param: 'user',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        UserFormModal,
        { data: { value } },
        'top',
      );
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

  /** Administrative reset — no old password, unlike the self-service flow. */
  protected setPassword(row: ErpUserRow): void {
    this.modalService.open(
      SetPasswordModal,
      { data: { userId: row._id, username: row.username } },
      'center',
    );
  }

  protected remove(row: ErpUserRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.users.deleteTitle',
        messageKey: 'factory.users.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.users.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
