import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Btn, ToastService } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { RecordStatusBadge } from '../components/record-status-badge';
import { UsersApi } from '../data-access/settings.api';
import { UserRow } from '../data-access/settings.models';
import { UserFormModal } from './user-form-modal';

/**
 * Settings › Users (`/settings/users`).
 *
 * The presence columns (`active_now`, `active_minutes`) are what make this list
 * worth reading — they are how the desk sees who is actually on the system.
 */
@Component({
  selector: 'app-users-page',
  templateUrl: './users-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Toolbar, DataTable, Btn, HasPermDirective, RecordStatusBadge],
  providers: [
    ...provideModal(),
    provideDataTable<UserRow>({
      fetch: (query) => inject(UsersApi).list(query),

      headerKeys: [
        { key: 'username', labelKey: 'hd.settings.users.fields.username', fixed: true },
        { key: 'name', labelKey: 'hd.settings.users.fields.name' },
        { key: 'email', labelKey: 'hd.settings.users.fields.email' },
        { key: 'active', labelKey: 'hd.settings.users.fields.presence' },
        { key: 'usage', labelKey: 'hd.settings.users.fields.usage' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.users.emptyTitle',
          descriptionKey: 'hd.settings.users.emptyHint',
        },
      },
    }),
  ],
})
export class UsersPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(UsersApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<UserRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected open(value: 'new' | UserRow): void {
    this.modals
      .open(UserFormModal, { data: { value } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  protected remove(row: UserRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.users.deleteTitle',
        messageKey: 'hd.settings.users.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.uuid),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.users.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }

  /** `active_minutes` is a duration in minutes; show it as hours past an hour. */
  protected usage(row: UserRow): string {
    const minutes = row.active?.active_minutes ?? 0;
    if (!minutes) return '—';
    if (minutes < 60) return this.transloco.translate('hd.settings.users.minutes', { minutes });
    return this.transloco.translate('hd.settings.users.hours', {
      hours: Math.round((minutes / 60) * 10) / 10,
    });
  }
}
