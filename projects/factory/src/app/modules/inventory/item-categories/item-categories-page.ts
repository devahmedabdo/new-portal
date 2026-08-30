import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { map } from 'rxjs';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space-core-permissions';
import { LocalizedPipe } from '@space-core-translate';
import {
  ConfirmService,
  injectModalHost,
  ModalRouteService,
  ModalService,
  provideModal,
} from '@space-ui/modal';
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
import {
  DataTable,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space-ui-entity';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ItemCategoriesApi, ItemsApi } from '../data-access/inventory.api';
import { ItemCategoryRow, usableValue } from '../data-access/inventory.models';
import { ItemCategoryFormModal } from './item-category-form-modal';

/**
 * Item categories (`/inventory/categories`) — how the factory groups what it
 * buys, makes and stores.
 *
 * Flat by design: the API has no `parentId` and no tree endpoint, so this is a
 * plain list. Nesting is a likely later addition, which is why nothing here
 * assumes a category cannot gain a parent.
 *
 * Deleting is guarded twice, the same way roles are. `categoryId` is required
 * on every item, so the server refuses while the category still holds any —
 * this page asks first so it can offer to show them instead of relaying
 * `Cannot delete resource because dependent records exist`.
 *
 * Deactivating is the softer option and is offered on the form: the category
 * drops out of the item picker while its existing items keep it.
 */
@Component({
  selector: 'app-item-categories-page',
  templateUrl: './item-categories-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    Btn,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ItemCategoryRow>({
      fetch: (query) => inject(ItemCategoriesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'description', labelKey: 'factory.itemCategories.fields.description', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name.ar`, `name.en` and `description` server-side.
      search: { placeholder: 'factory.itemCategories.searchPlaceholder' },
      filter: { active: true, columns: ['isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.itemCategories.emptyTitle',
          descriptionKey: 'factory.itemCategories.emptyHint',
          actions: [
            {
              labelKey: 'factory.itemCategories.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.itemCategoriesCreate,
              run: () => inject(ModalRouteService).openParam('category', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.itemCategories.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ItemCategoriesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(ItemCategoriesApi);
  private readonly items = inject(ItemsApi);
  private readonly store = injectDataTable<ItemCategoryRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?category=new` or `?category=<id>`. */
  protected readonly categoryRoute = injectModalHost().bind({
    param: 'category',
    open: (value: unknown) => {
      const ref = this.modalService.open(ItemCategoryFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Ask what the category still holds before offering to delete it. A category
   * with items cannot be deleted at all, so the only useful next step is
   * showing them — `f.categoryId` is the items list own filter param.
   */
  protected remove(row: ItemCategoryRow): void {
    this.items
      .byCategory(row._id, { limit: 1 })
      .pipe(
        map((page) =>
          page.pagination?.mode === 'full' ? page.pagination.total : page.items.length,
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (held) => (held > 0 ? this.showItems(row) : this.confirmDelete(row)),
        // The count is an optimisation, not a gate: if it fails, fall through
        // to the delete and let the server refusal be the answer.
        error: () => this.confirmDelete(row),
      });
  }

  private showItems(row: ItemCategoryRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.itemCategories.inUseTitle',
        messageKey: 'factory.itemCategories.inUseMessage',
        color: 'warning',
        confirmKey: 'factory.itemCategories.viewItems',
      })
      .then((ok) => {
        if (!ok) return;
        void this.router.navigate(['/inventory/items'], {
          queryParams: { 'f.categoryId': row._id },
        });
      });
  }

  private confirmDelete(row: ItemCategoryRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.itemCategories.deleteTitle',
        messageKey: 'factory.itemCategories.deleteMessage',
        color: 'error',
      })
      .then((ok) => {
        if (!ok) return;
        this.api
          .remove(row._id)
          .pipe(takeUntilDestroyed(this.destroyRef))
          .subscribe(() => {
            this.toaster.show({
              icon: 'delete',
              message: this.transloco.translate('factory.itemCategories.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
