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
import { SectionsApi } from '../data-access/settings.api';
import { SectionRow } from '../data-access/settings.models';
import { SectionFormModal } from './section-form-modal';

/** Settings › Sections (`/settings/sections`) — the ticket taxonomy. */
@Component({
  selector: 'app-sections-page',
  templateUrl: './sections-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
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
    provideDataTable<SectionRow>({
      fetch: (query) => inject(SectionsApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'hd.settings.sections.title', fixed: true },
        { key: 'childs', labelKey: 'hd.settings.sections.childCount' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'hd.settings.sections.emptyTitle',
          descriptionKey: 'hd.settings.sections.emptyHint',
        },
      },
    }),
  ],
})
export class SectionsPage {
  protected readonly PERM = PERM;

  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly api = inject(SectionsApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly store = injectDataTable<SectionRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected open(value: 'new' | SectionRow): void {
    this.modals
      .open(SectionFormModal, { data: { value } }, 'top')
      .closed.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
  }

  protected remove(row: SectionRow): void {
    void this.confirm
      .ask({
        titleKey: 'hd.settings.sections.deleteTitle',
        messageKey: 'hd.settings.sections.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row.id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          message: this.transloco.translate('hd.settings.sections.deleted'),
          icon: 'delete',
          type: 'error',
          header: this.transloco.translate('common.deleted'),
        });
        this.store.revalidate();
      });
  }
}
