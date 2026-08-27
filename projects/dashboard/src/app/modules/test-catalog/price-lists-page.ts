import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import { injectModalHost, ModalService, provideModal } from '@space-ui/modal';
import { Badge, Breadcrumb, Btn, Option, PageTitle, provideBreadcrumb, Select, ToastService } from '@space-ui/ui';
import { DataTable, FilterColumn, FilterField, FilterMenu, injectDataTable, provideDataTable, Toolbar } from '@space-ui-entity';

import { PRICE_LIST_TYPES } from '../../core/models/lis.enums';
import { PERM } from '../../core/permissions/perm-keys';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { PriceListsApi } from './data-access/test-catalog.api';
import { PriceListRow } from './data-access/test-catalog.models';
import { PriceListFormModal } from './price-list-form-modal';

/**
 * Price lists (`/price-lists`) — API guide section 5.4.
 *
 * Exactly one list is the default, and that is the one a visit uses when
 * created without an explicit `priceList`. Making another list the default is
 * a dedicated endpoint, so it is a row action rather than a form field.
 */
@Component({
  selector: 'app-price-lists-page',
  templateUrl: './price-lists-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Breadcrumb,
    PageTitle,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideBreadcrumb([{ labelKey: 'lis.priceLists.title', link: ['/price-lists'] }]),
    provideDataTable<PriceListRow>({
      fetch: (query) => inject(PriceListsApi).list(query),

      headerKeys: [
        { key: 'name', labelKey: 'lis.priceLists.fields.name', fixed: true },
        { key: 'type', labelKey: 'lis.priceLists.fields.type' },
        { key: 'isDefault', labelKey: 'lis.priceLists.fields.isDefault' },
        { key: 'status', labelKey: 'common.status' },
        { key: 'actions', labelKey: 'common.actions' },
      ],

      limiter: true,
      search: { placeholder: 'lis.priceLists.searchPlaceholder' },
      filter: { active: true, columns: ['type', 'status'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.priceLists.emptyTitle',
          descriptionKey: 'lis.priceLists.emptyHint',
          actions: [
            {
              labelKey: 'lis.priceLists.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.priceListsCreate,
              run: () =>
                inject(ModalService).open(
                  PriceListFormModal,
                  { data: { value: 'new' } },
                  'top',
                ),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.priceLists.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class PriceListsPage {
  protected readonly PERM = PERM;
  protected readonly types = PRICE_LIST_TYPES;

  private readonly api = inject(PriceListsApi);
  private readonly store = injectDataTable<PriceListRow>();
  private readonly modalService = inject(ModalService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly priceListRoute = injectModalHost().bind({
    param: 'priceList',
    open: (value: unknown) =>
      this.modalService.open(PriceListFormModal, { data: { value } }, 'top'),
  });

  /** Make this list the one new visits price against. */
  protected setDefault(row: PriceListRow, event: Event): void {
    event.stopPropagation();
    if (row.isDefault) return;

    this.api
      .setDefault(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          message: this.transloco.translate('lis.priceLists.defaultSet'),
          icon: 'circle-check',
          type: 'success',
        });
        // Exactly one list is default, so every row's flag may have changed.
        this.store.revalidate();
      });
  }
}
