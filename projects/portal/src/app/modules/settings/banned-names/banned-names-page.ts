import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Btn, ToastService } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { BannedNamesApi } from '../data-access/settings.api';
import { BannedNameRow } from '../data-access/settings.models';
import { BannedNameFormModal } from './banned-name-form-modal';

/** Settings › Banned names (`/settings/banned-names`) — names tenants may not use. */
@Component({
  selector: 'app-banned-names-page',
  templateUrl: './banned-names-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, Toolbar, DataTable, Btn, HasPermDirective],
  providers: [
    ...provideModal(),
    provideDataTable<BannedNameRow>({
      fetch: (query) => inject(BannedNamesApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'hd.settings.bannedNames.fields.name', fixed: true },
        { key: 'creator', labelKey: 'hd.settings.common.creator' },
        { key: 'createdAt', labelKey: 'hd.settings.common.createdAt' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.bannedNames.emptyTitle',
          descriptionKey: 'hd.settings.bannedNames.emptyHint',
        },
      },
    }),
  ],
})
export class BannedNamesPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(BannedNamesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<BannedNameRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected add(): void {
    this.modals
      .open(BannedNameFormModal, {}, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  protected remove(row: BannedNameRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.bannedNames.deleteTitle',
        messageKey: 'hd.settings.bannedNames.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.bannedNames.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
