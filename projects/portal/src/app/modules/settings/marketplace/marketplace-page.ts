import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ModalService, provideModal } from '@space-ui/modal';
import { Btn, TooltipDirective } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { MarketplaceApi } from '../data-access/settings.api';
import { MarketplaceAppRow } from '../data-access/settings.models';
import { AppDetailModal } from './app-detail-modal';
import { MarketplaceStatusBadge } from './marketplace-status-badge';
import { StatusChangeModal } from './status-change-modal';

/**
 * Settings › Marketplace (`/settings/marketplace`).
 *
 * The review queue for third-party apps. Reading is gated by `marketplaceView`
 * and every state change by `marketplaceManage` — the legacy expressed the
 * second by truncating the column array, which hid the control but left the
 * handler reachable.
 */
@Component({
  selector: 'app-marketplace-page',
  templateUrl: './marketplace-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    Btn,
    TooltipDirective,
    HasPermDirective,
    MarketplaceStatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<MarketplaceAppRow>({
      fetch: (query) => inject(MarketplaceApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'hd.settings.marketplace.fields.name', fixed: true },
        { key: 'downloads', labelKey: 'hd.settings.marketplace.fields.downloads' },
        { key: 'status', labelKey: 'hd.settings.marketplace.fields.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.marketplace.emptyTitle',
          descriptionKey: 'hd.settings.marketplace.emptyHint',
        },
      },
    }),
  ],
})
export class MarketplacePage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly store = injectDataTable<MarketplaceAppRow>();
  private readonly destroyRef = inject(DestroyRef);

  /** The sheet can accept an app outright, so a close-with-true refreshes. */
  protected openDetail(row: MarketplaceAppRow): void {
    this.modals
      .open(AppDetailModal, { data: { uuid: row.uuid } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((changed) => {
        if (changed) this.store.revalidate();
      });
  }

  protected changeStatus(row: MarketplaceAppRow): void {
    this.modals
      .open(
        StatusChangeModal,
        { data: { uuid: row.uuid, name: row.name, current: row.status } },
        'top',
      )
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((changed) => {
        if (changed) this.store.revalidate();
      });
  }
}
