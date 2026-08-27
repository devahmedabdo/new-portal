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
import { AlertsApi } from '../data-access/settings.api';
import { AlertRow } from '../data-access/settings.models';
import { AlertFormModal } from './alert-form-modal';

/**
 * Settings › Alerts (`/settings/alerts`) — broadcasts shown inside tenant apps.
 *
 * The publish date is the column that matters: an alert with none is a draft,
 * and one dated in the future has not gone out yet.
 */
@Component({
  selector: 'app-alerts-page',
  templateUrl: './alerts-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<AlertRow>({
      fetch: (query) => inject(AlertsApi).list(query),
      headerKeys: [
        { key: 'title', labelKey: 'hd.settings.alerts.fields.title', fixed: true },
        { key: 'system', labelKey: 'hd.settings.alerts.fields.system' },
        { key: 'type', labelKey: 'hd.settings.alerts.fields.type' },
        { key: 'audience', labelKey: 'hd.settings.alerts.fields.audience' },
        { key: 'published_at', labelKey: 'hd.settings.alerts.fields.publishAt' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.alerts.emptyTitle',
          descriptionKey: 'hd.settings.alerts.emptyHint',
        },
      },
    }),
  ],
})
export class AlertsPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(AlertsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<AlertRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected open(value: 'new' | AlertRow): void {
    this.modals
      .open(AlertFormModal, { data: { value } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  /** Empty `service_codes` means every tenant sees it. */
  protected audience(row: AlertRow): string {
    const codes = row.service_codes ?? [];
    return codes.length
      ? this.transloco.translate('hd.settings.alerts.someTenants', { count: codes.length })
      : this.transloco.translate('hd.settings.alerts.allTenants');
  }

  protected remove(row: AlertRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.alerts.deleteTitle',
        messageKey: 'hd.settings.alerts.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.alerts.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
