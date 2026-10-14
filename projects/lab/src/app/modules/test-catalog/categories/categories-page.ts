import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { forkJoin } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar, refreshOnClose } from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TestCategoriesApi } from '../data-access/test-catalog.api';
import { TestCategoryRow } from '../data-access/test-catalog.models';
import { CategoryFormModal } from './category-form-modal';

/**
 * Test categories (`/test-categories`) — API guide section 5.2.
 *
 * Categories group the test catalogue; `order` is where each prints on a
 * report, and the list is sorted by it.
 */
@Component({
  selector: 'app-categories-page',
  templateUrl: './categories-page.html',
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
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TestCategoryRow>({
      fetch: (query) => inject(TestCategoriesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.categories.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.categories.fields.name' },
        // Where it prints on a report; the list itself is sorted by it.
        { key: 'order', labelKey: 'lis.categories.fields.order', hideable: true },
        { key: 'status', labelKey: 'common.status' },
      ],

      limiter: true,
      search: { placeholder: 'lis.categories.searchPlaceholder' },
      filter: { active: true, columns: ['status'] },

      bulkActions: {
        actions: [
          {
            id: 'delete',
            labelKey: 'common.delete',
            icon: 'delete',
            danger: true,
            perm: PERM.testCategoriesDelete,
          },
        ],
        trackBy: (row) => row._id,
        onAction: (_action, rows, host) => {
          const confirm = inject(ConfirmService);
          const api = inject(TestCategoriesApi);
          const toaster = inject(ToastService);
          const transloco = inject(TranslocoService);
          const store = injectDataTable<TestCategoryRow>();
        
          void confirm
            .ask({
              titleKey: 'lis.categories.deleteTitle',
              messageKey: 'lis.categories.deleteMessage',
              color: 'error',
              // No bulk endpoint for the catalogue — one DELETE per row, and
              // `forkJoin` is what makes them one unit of work the dialog can
              // wait on. It replaced a hand-rolled countdown that could not
              // report a failed row at all.
              action: () => forkJoin(rows.map((row) => api.remove(row._id))),
            })
            .then((ok) => {
              if (!ok) return;
              host.selection.set([]);
              toaster.show({
                icon: 'delete',
                message: transloco.translate('lis.categories.deleted'),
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
          titleKey: 'lis.categories.emptyTitle',
          descriptionKey: 'lis.categories.emptyHint',
          actions: [
            {
              labelKey: 'lis.categories.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.testCategoriesCreate,
              run: () =>
                inject(ModalService).open(
                  CategoryFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.categories.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CategoriesPage {
  protected readonly PERM = PERM;

  private readonly modalService = inject(ModalService);

  protected readonly categoryRoute = injectModalHost().bind({
    param: 'category',
    open: (value: unknown) =>
      refreshOnClose(this.modalService.open(CategoryFormModal, { data: { value } }, 'top')),
  });

  /**
   * The category this one sits under, for the line above its name — empty for
   * a top-level one, and for a child whose parent the list read as a bare id.
   */
  protected parentName(row: TestCategoryRow): string {
    const parent = row.parent;
    return parent && typeof parent !== 'string' ? parent.name : '';
  }
}
