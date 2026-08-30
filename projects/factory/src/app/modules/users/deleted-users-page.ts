import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService } from '@space-ui/modal';
import { Btn, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { UsersApi } from './data-access/users.api';
import { erpRole, ErpUserRow } from './data-access/users.models';

/**
 * Deleted users (`/users/deleted`) — the restore queue.
 *
 * A soft-deleted user fails login with `403 Account is inactive` and their
 * refresh stops working, but the record is still there, so restoring is the
 * whole point of this screen. Nothing in the ERP is ever destroyed permanently:
 * there is no hard-delete endpoint and no `hard_delete` permission code.
 *
 * The rows are narrowed to `status === 'deleted'` on the way in. `GET
 * /users/deleted` is supposed to return only those, and when it does this
 * filter is a no-op — but the guard is cheap and a live user showing up under a
 * "restore" heading would be actively misleading.
 */
@Component({
  selector: 'app-deleted-users-page',
  templateUrl: './deleted-users-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
  providers: [
    provideDataTable<ErpUserRow>({
      fetch: (query) =>
        inject(UsersApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'factory.users.fields.name', fixed: true },
        { key: 'username', labelKey: 'factory.users.fields.username' },
        { key: 'role', labelKey: 'factory.users.fields.role' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'factory.users.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.users.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.users.noDeletedTitle',
          descriptionKey: 'factory.users.noDeletedHint',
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
export class DeletedUsersPage {
  protected readonly PERM = PERM;
  protected readonly role = erpRole;

  private readonly api = inject(UsersApi);
  private readonly store = injectDataTable<ErpUserRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected restore(row: ErpUserRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.users.restoreTitle',
        messageKey: 'factory.users.restoreMessage',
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
              message: this.transloco.translate('factory.users.restored'),
              type: 'success',
            });
            this.store.revalidate();
          });
      });
  }
}
