import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Alert, Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { firstValueFrom } from 'rxjs';

import { PERM } from '../../core/permissions/perm-keys';
import { ConnectorFormModal } from './connector-form-modal';
import { ConnectorKeyModal } from './connector-key-modal';
import { InstrumentConnectorsApi } from './data-access/instruments.api';
import { ConnectorRow, isConnectorOnline } from './data-access/instruments.models';

/**
 * `/instrument-connectors` — the desktop programs in the laboratory that hold
 * the analysers' links, whether each is online, and their keys.
 *
 * A connector is online while it reports in: it beats every 30 seconds, and two
 * minutes of silence reads as offline. Its key is shown once, when it is created
 * or replaced; a lost key is replaced, never recovered.
 */
@Component({
  selector: 'app-connectors-page',
  templateUrl: './connectors-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, RouterLink, Toolbar, DataTable, Btn, Badge, Alert, HasPermDirective],
  providers: [
    ...provideModal(),
    provideDataTable<ConnectorRow>({
      fetch: (query) => inject(InstrumentConnectorsApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'lis.instruments.connector.name', fixed: true },
        { key: 'status', labelKey: 'lis.instruments.connector.status' },
        { key: 'hostname', labelKey: 'lis.instruments.connector.hostname', hideable: true },
        { key: 'version', labelKey: 'lis.instruments.connector.version', hideable: true },
        { key: 'key', labelKey: 'lis.instruments.connector.key' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'lis.instruments.connector.searchPlaceholder' },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.instruments.connector.emptyTitle',
          descriptionKey: 'lis.instruments.connector.emptyHint',
          actions: [
            {
              labelKey: 'lis.instruments.connector.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.instrumentsCreate,
              run: () => inject(ModalService).open(ConnectorFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: { titleKey: 'lis.instruments.connector.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class ConnectorsPage {
  protected readonly PERM = PERM;
  protected readonly isOnline = isConnectorOnline;

  private readonly api = inject(InstrumentConnectorsApi);
  private readonly store = injectDataTable<ConnectorRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly connectorRoute = injectModalHost().bind({
    param: 'connector',
    open: (value: unknown) => {
      const ref = this.modalService.open(ConnectorFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** A new key; the old one stops working the moment it is issued. */
  protected rotate(row: ConnectorRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.instruments.connector.rotateTitle',
        messageKey: 'lis.instruments.connector.rotateMessage',
        color: 'warning',
        action: () => firstValueFrom(this.api.rotateKey(row._id)),
      })
      .then((result) => {
        const issued = result as unknown as { key?: string } | boolean;
        if (!issued) return;
        this.store.revalidate();
        if (typeof issued === 'object' && issued.key) {
          this.modalService.open(ConnectorKeyModal, { data: { name: row.name, key: issued.key } }, 'top');
        }
      });
  }

  protected remove(row: ConnectorRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.instruments.connector.deleteTitle',
        messageKey: 'lis.instruments.connector.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', message: this.transloco.translate('lis.instruments.connector.deleted'), type: 'error' });
        this.store.revalidate();
      });
  }
}
