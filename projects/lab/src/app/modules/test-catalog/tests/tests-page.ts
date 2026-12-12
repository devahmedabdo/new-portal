import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { forkJoin } from 'rxjs';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar, refreshOnClose } from '@space/ui-entity';

import { SAMPLE_TYPES } from '../../../core/models/lis.enums';
import { PERM } from '../../../core/permissions/perm-keys';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TubeChips } from '../../../shared/tube-chips/tube-chips';
import { CatalogueImportModal } from '../catalogue-import/catalogue-import-modal';
import { TestDefinitionsApi } from '../data-access/test-catalog.api';
import { TestDefinitionRow } from '../data-access/test-catalog.models';
import { TestFormModal } from './test-form-modal';

/**
 * Test definitions (`/test-definitions`) — API guide section 5.3.
 *
 * A definition is the catalogue entry ("CBC"); the parameters it measures are
 * picked in the modal from the shared Parameters catalogue.
 *
 * "Import catalogue" pulls the platform catalogue into this laboratory — the
 * usual way a new lab gets its first thousand tests, and a safe way for an
 * existing one to pick up what the platform has added since.
 */
@Component({
  selector: 'app-tests-page',
  templateUrl: './tests-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    MoneyPipe,
    StatusBadge,
    TubeChips,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TestDefinitionRow>({
      fetch: (query) => inject(TestDefinitionsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.tests.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.tests.fields.name' },
        // Where it prints within its category on a report; the list is sorted by it.
        { key: 'order', labelKey: 'lis.tests.fields.order', hideable: true },
        { key: 'sampleType', labelKey: 'lis.tests.fields.sampleType', hideable: true },
        // The tubes it can be drawn into — what a visit groups its samples and labels by.
        { key: 'tubes', labelKey: 'lis.tests.fields.tubes', hideable: true },
        { key: 'turnaroundTime', labelKey: 'lis.tests.fields.turnaround', hideable: true },
        { key: 'defaultPrice', labelKey: 'lis.tests.fields.defaultPrice' },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      // Tests are named and coded in Latin: the box types Latin on an Arabic keyboard too.
      search: { placeholder: 'lis.tests.searchPlaceholder', latinKeys: true },
      filter: { active: true, columns: ['category', 'sampleType', 'status'] },

      // Soft delete: the analysis leaves the catalogue with its parameters,
      // prices and intervals kept, and comes back from «deleted records».
      // Visits that already carry it keep it.
      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.testDefinitionsDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(TestDefinitionsApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<TestDefinitionRow>();

          void confirm
            .ask({
              titleKey: 'lis.tests.deleteTitle',
              messageKey: 'lis.tests.deleteMessage',
              color: 'error',
              confirmKey: 'common.delete',
              // No bulk endpoint — one DELETE per row, held together so the
              // dialog waits on all of them and stays open on one refused.
              action: () => forkJoin(rows.map((row) => api.remove(row._id))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.tests.deleted'),
                type: 'error',
                header: transloco.translate('common.deleted'),
              });
              store.revalidate();
            });
        },
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.tests.emptyTitle',
          descriptionKey: 'lis.tests.emptyHint',
          actions: [
            {
              // A new laboratory's first move: take the platform catalogue.
              labelKey: 'lis.catalogueImport.action',
              icon: 'cloud-download',
              variant: 'primary',
              perm: PERM.catalogueImport,
              run: () => inject(ModalService).open(CatalogueImportModal, {}, 'top'),
            },
            {
              labelKey: 'lis.tests.add',
              icon: 'plus',
              perm: PERM.testDefinitionsCreate,
              run: () =>
                inject(ModalService).open(TestFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.tests.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TestsPage {
  protected readonly PERM = PERM;
  protected readonly sampleTypes = SAMPLE_TYPES;

  private readonly modalService = inject(ModalService);
  private readonly store = injectDataTable<TestDefinitionRow>();
  private readonly destroyRef = inject(DestroyRef);

  protected readonly testRoute = injectModalHost().bind({
    param: 'test',
    open: (value: unknown) =>
      refreshOnClose(this.modalService.open(TestFormModal, { data: { value } }, 'top')),
  });

  /** Pull the platform catalogue in; refresh the list when something landed. */
  protected openImport(): void {
    const ref = this.modalService.open(CatalogueImportModal, {}, 'top');
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((imported) => {
      if (imported) this.store.revalidate();
    });
  }
}
