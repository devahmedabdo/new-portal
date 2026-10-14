import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { Badge, Btn, ToastService } from '@space/ui';
import { DataTable, injectDataTable, provideDataTable, Toolbar } from '@space/ui-entity';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';

import { PERM } from '../../core/permissions/perm-keys';
import { InstrumentsApi } from './data-access/instruments.api';
import { InstrumentRow, linkStateColor } from './data-access/instruments.models';
import { InstrumentFormModal } from './instrument-form-modal';

/**
 * `/instruments` — the analysers on the laboratory's benches.
 *
 * A row says how each is reached (serial or TCP, ASTM or HL7), which connector
 * holds its link and what that connector last reported about it, and how many
 * of its codes are mapped. The code table is a page of its own: a blood-count
 * analyser has thirty codes, and a modal is the wrong place for a table that
 * size.
 */
@Component({
  selector: 'app-instruments-page',
  templateUrl: './instruments-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, DatePipe, RouterLink, Toolbar, DataTable, Btn, Badge, HasPermDirective],
  providers: [
    ...provideModal(),
    provideDataTable<InstrumentRow>({
      fetch: (query) => inject(InstrumentsApi).list(query),
      headerKeys: [
        { key: 'name', labelKey: 'lis.instruments.fields.name', fixed: true },
        { key: 'link', labelKey: 'lis.instruments.fields.link' },
        { key: 'protocol', labelKey: 'lis.instruments.fields.protocol' },
        { key: 'state', labelKey: 'lis.instruments.fields.state' },
        { key: 'mappings', labelKey: 'lis.instruments.fields.mappings' },
        { key: 'lastMessageAt', labelKey: 'lis.instruments.fields.lastMessage', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'lis.instruments.searchPlaceholder' },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.instruments.emptyTitle',
          descriptionKey: 'lis.instruments.emptyHint',
          actions: [
            {
              labelKey: 'lis.instruments.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.instrumentsCreate,
              run: () => inject(ModalService).open(InstrumentFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: { titleKey: 'lis.instruments.noMatch', badgeKey: 'common.filtered', badgeTone: 'neutral' },
      },
    }),
  ],
})
export class InstrumentsPage {
  protected readonly PERM = PERM;
  protected readonly linkStateColor = linkStateColor;

  private readonly api = inject(InstrumentsApi);
  private readonly store = injectDataTable<InstrumentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);
  private readonly router = inject(Router);

  /** Deep-linkable create/edit: `?instrument=new` or `?instrument=<id>`. */
  protected readonly instrumentRoute = injectModalHost().bind({
    param: 'instrument',
    open: (value: unknown) => {
      const ref = this.modalService.open(InstrumentFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected openMappings(row: InstrumentRow): void {
    void this.router.navigate(['/instruments', row._id, 'mappings']);
  }

  protected mappedCount(row: InstrumentRow): number {
    return (row.mappings ?? []).filter((m) => m.isActive !== false).length;
  }

  protected remove(row: InstrumentRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.instruments.deleteTitle',
        messageKey: 'lis.instruments.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({ icon: 'delete', message: this.transloco.translate('lis.instruments.deleted'), type: 'error' });
        this.store.revalidate();
      });
  }
}
