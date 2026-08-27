import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { ConfirmService, ModalService, provideModal } from '@space-ui/modal';
import { Btn, ToastService } from '@space-ui/ui';
import { DataTable, Toolbar, injectDataTable, provideDataTable } from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { ActivitiesApi } from '../data-access/settings.api';
import { ActivityRow } from '../data-access/settings.models';
import { ActivityFormModal } from './activity-form-modal';

/**
 * Settings › Activities (`/settings/activities`).
 *
 * Add and remove only — the API has no update for this resource, so there is
 * no edit action to offer.
 */
@Component({
  selector: 'app-activities-page',
  templateUrl: './activities-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    DatePipe,
    LocalizedPipe,
    Toolbar,
    DataTable,
    Btn,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ActivityRow>({
      fetch: (query) => inject(ActivitiesApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'hd.settings.activities.title', fixed: true },
               { key: 'creator', labelKey: 'hd.settings.common.creator' },
        { key: 'createdAt', labelKey: 'hd.settings.common.createdAt' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.activities.emptyTitle',
          descriptionKey: 'hd.settings.activities.emptyHint',
        },
      },
    }),
  ],
})
export class ActivitiesPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(ActivitiesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<ActivityRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected add(): void {
    this.modals
      .open(ActivityFormModal, {}, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  protected remove(row: ActivityRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.activities.deleteTitle',
        messageKey: 'hd.settings.activities.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.uuid),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.activities.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
