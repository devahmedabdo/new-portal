import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TenantsApi } from '../data-access/tenants.api';
import { TenantRow } from '../data-access/tenants.models';
import { DeleteTenantForeverModal } from './delete-tenant-forever-modal';

/**
 * Deleted tenants (`/tenants/deleted`) — the restore queue.
 *
 * Soft delete hides a lab from the main list; the record, its users and its data
 * are all still there, so restoring is the whole point of this screen.
 *
 * The rows are narrowed to `status === 'deleted'` on the way in. `GET
 * /tenants/deleted` is supposed to return only those, and when it does this
 * filter is a no-op — but the guard is cheap and a live tenant showing up under
 * a "restore" heading would be actively misleading.
 *
 * It is also the only place a customer is deleted FOR GOOD (`DeleteTenantForeverModal`,
 * `tenants:hard_delete`): only once it is in this list, after a look at what goes.
 */
@Component({
  selector: 'app-deleted-tenants-page',
  templateUrl: './deleted-tenants-page.html',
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
    provideDataTable<TenantRow>({
      fetch: (query) =>
        inject(TenantsApi)
          .deleted(query)
          .pipe(
            map((page) => ({
              ...page,
              items: page.items.filter((row) => row.status === 'deleted'),
            })),
          ),

      headerKeys: [
        { key: 'name', labelKey: 'portal.tenants.fields.name', fixed: true },
        { key: 'code', labelKey: 'portal.tenants.fields.code' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'deletedAt', labelKey: 'portal.tenants.fields.deletedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'portal.tenants.searchPlaceholder' },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'portal.tenants.noDeletedTitle',
          descriptionKey: 'portal.tenants.noDeletedHint',
        },
        filtered: {
          titleKey: 'portal.tenants.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeletedTenantsPage {
  protected readonly PERM = PERM;

  private readonly api = inject(TenantsApi);
  private readonly store = injectDataTable<TenantRow>();
  private readonly confirm = inject(ConfirmService);
  private readonly modals = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deletes the customer for good, after showing what goes; the list reloads once it is gone. */
  protected deleteForever(row: TenantRow): void {
    const ref = this.modals.open(
      DeleteTenantForeverModal,
      { data: { tenantId: row._id, code: row.code, name: row.name } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((gone) => {
      if (gone) this.store.revalidate();
    });
  }

  protected restore(row: TenantRow): void {
    void this.confirm
      .ask({
        titleKey: 'portal.tenants.restoreTitle',
        messageKey: 'portal.tenants.restoreMessage',
        color: 'success',
        confirmKey: 'common.restore',
        action: () => this.api.restore(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('portal.tenants.restored'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }
}
