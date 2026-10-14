import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ItemsApi } from '../data-access/inventory.api';
import { ItemEnums, ItemRow, usableValue } from '../data-access/inventory.models';
import { ItemFormModal } from './item-form-modal';

/**
 * Items (`/inventory/items`) — the factory catalogue: what is bought, made,
 * stored and sold.
 *
 * Everything the ERP will later book points at a row here, which is why this is
 * the screen the rest of inventory exists to serve. `category` and `baseUom`
 * are populated by the API on list AND detail, so the table renders them with
 * no extra lookups.
 *
 * There is no dependency guard on delete yet: nothing references items until
 * the stock-movement module lands. That will change, and this page will need a
 * pre-delete check like the ones on categories and roles when it does.
 */
@Component({
  selector: 'app-items-page',
  templateUrl: './items-page.html',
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
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ItemRow>({
      fetch: (query) => inject(ItemsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'category', labelKey: 'factory.items.fields.category' },
        { key: 'type', labelKey: 'factory.items.fields.type' },
        { key: 'baseUom', labelKey: 'factory.items.fields.baseUom' },
        { key: 'tracking', labelKey: 'factory.items.fields.tracking', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name.ar`, `name.en`, `barcode` and `paperSpec.grade`
      // server-side — so a search for "fluting" finds every fluting item.
      search: { placeholder: 'factory.items.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['type', 'categoryId', 'baseUomId', 'tracking', 'isActive'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.items.emptyTitle',
          descriptionKey: 'factory.items.emptyHint',
          actions: [
            {
              labelKey: 'factory.items.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.itemsCreate,
              run: () => inject(ModalRouteService).openParam('item', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.items.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ItemsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(ItemsApi);
  private readonly store = injectDataTable<ItemRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Fetched so the type and tracking filters cannot drift from the server. */
  protected readonly enums = signal<ItemEnums>({ types: [], tracking: [] });

  /**
   * Open one item's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split is the
   * point: a product is added the day it is first bought — a name, a category, a
   * type, a unit — while its reorder level is a decision taken after a season of
   * consumption and its paper spec is nine laboratory readings. A modal holding
   * all twenty-four fields asked the first person for the other two's answers,
   * and got placeholders.
   */
  protected openItem(row: ItemRow): void {
    void this.router.navigate(['/inventory/items', row._id]);
  }

  /** `?item=new` only — the create modal. Editing lives on the page above. */
  protected readonly itemRoute = injectModalHost().bind({
    param: 'item',
    open: (value: unknown) => {
      const ref = this.modalService.open(ItemFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }

  protected remove(row: ItemRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.items.deleteTitle',
        messageKey: 'factory.items.deleteMessage',
        color: 'error',
        action: () =>
          this.api
            .remove(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.items.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
