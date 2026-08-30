import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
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
import { Badge, Btn, Option, Select, ToastService, TooltipDirective } from '@space-ui/ui';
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
import { WarehousesApi } from '../data-access/inventory.api';
import { usableValue, WarehouseRow, WarehouseType } from '../data-access/inventory.models';
import { WarehouseFormModal } from './warehouse-form-modal';

/**
 * Warehouses (`/inventory/warehouses`) — where stock is held.
 *
 * A warehouse is a storage LOCATION, not a branch: it never restricts who may
 * see a record, since the ERP has no branch scoping at all. It only says where
 * quantity sits.
 *
 * Three row actions beyond edit, all guarded by `erp_warehouses:update`:
 *
 *  - **Make default** — at most one warehouse holds the flag, and the server
 *    demotes the previous holder itself. Another row therefore changed, which
 *    is why this refetches rather than patching the one row.
 *  - **Activate / deactivate** — drops the warehouse out of `/lookup` while its
 *    records stay readable. Separate from delete, which hides it entirely.
 *  - **Delete** — soft, recoverable. Deleting the default leaves the
 *    installation without one, so that case is called out before it happens.
 */
@Component({
  selector: 'app-warehouses-page',
  templateUrl: './warehouses-page.html',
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
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<WarehouseRow>({
      fetch: (query) => inject(WarehousesApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'type', labelKey: 'factory.warehouses.fields.type' },
        { key: 'address', labelKey: 'factory.warehouses.fields.address', hideable: true },
        { key: 'phone', labelKey: 'factory.warehouses.fields.phone', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name.ar`, `name.en` and `address` server-side.
      search: { placeholder: 'factory.warehouses.searchPlaceholder' },
      filter: { active: true, columns: ['type', 'isActive', 'isDefault'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.warehouses.emptyTitle',
          descriptionKey: 'factory.warehouses.emptyHint',
          actions: [
            {
              labelKey: 'factory.warehouses.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.warehousesCreate,
              run: () => inject(ModalRouteService).openParam('warehouse', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.warehouses.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class WarehousesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(WarehousesApi);
  private readonly store = injectDataTable<WarehouseRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Fetched so the type filter cannot drift from the server vocabulary. */
  protected readonly types = signal<WarehouseType[]>([]);

  /** Deep-linkable create/edit modal: `?warehouse=new` or `?warehouse=<id>`. */
  protected readonly warehouseRoute = injectModalHost().bind({
    param: 'warehouse',
    open: (value: unknown) => {
      const ref = this.modalService.open(WarehouseFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  constructor() {
    this.api
      .types()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((types) => this.types.set(types));
  }

  /**
   * Promote to default. The previous holder is demoted server-side, so the
   * whole list is refetched — patching just this row would leave the old
   * default still badged.
   */
  protected makeDefault(row: WarehouseRow): void {
    this.api
      .setDefault(row._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.warehouses.defaultSet'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected toggleActive(row: WarehouseRow): void {
    const next = !row.isActive;
    this.api
      .setActive(row._id, next)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: next ? 'check-mark' : 'pause',
          message: this.transloco.translate(
            next ? 'factory.warehouses.activated' : 'factory.warehouses.deactivated',
          ),
          type: next ? 'success' : 'warning',
        });
        this.store.revalidate();
      });
  }

  /**
   * Deleting the default is allowed but leaves the installation without one, so
   * that case gets its own wording rather than the generic delete prompt.
   */
  protected remove(row: WarehouseRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.warehouses.deleteTitle',
        messageKey: row.isDefault
          ? 'factory.warehouses.deleteDefaultMessage'
          : 'factory.warehouses.deleteMessage',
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
              message: this.transloco.translate('factory.warehouses.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
