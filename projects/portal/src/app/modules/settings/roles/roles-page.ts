import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Btn, ToastService } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { RecordStatusBadge } from '../components/record-status-badge';
import { RolesApi } from '../data-access/settings.api';
import { RoleRow } from '../data-access/settings.models';
import { RoleFormModal } from './role-form-modal';

/**
 * Settings › Roles (`/settings/roles`).
 *
 * The user count is the column that matters: it is what tells you whether a
 * role can safely be changed, and the API refuses to delete one still in use.
 */
@Component({
  selector: 'app-roles-page',
  templateUrl: './roles-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Toolbar,
    DataTable,
    Btn,
    Badge,
    HasPermDirective,
    RecordStatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<RoleRow>({
      fetch: (query) => inject(RolesApi).list(query),
      headerKeys: [
        { key: 'title', labelKey: 'hd.settings.roles.title', fixed: true },
        { key: 'users_count', labelKey: 'hd.settings.roles.userCount' },
        { key: 'createdAt', labelKey: 'hd.settings.common.createdAt' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.roles.emptyTitle',
          descriptionKey: 'hd.settings.roles.emptyHint',
        },
      },
    }),
  ],
})
export class RolesPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(RolesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<RoleRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected open(value: 'new' | RoleRow): void {
    this.modals
      .open(RoleFormModal, { data: { value } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  protected remove(row: RoleRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.roles.deleteTitle',
        messageKey: 'hd.settings.roles.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.uuid),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.roles.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
