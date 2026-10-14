import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { ConfirmService, injectModalHost, ModalService, provideModal } from '@space/ui-modal';
import { Badge, Btn, Option, Select, ToastService } from '@space/ui';
import {
  DataTable,
  DateRangeFilter,
  FilterColumn,
  FilterField,
  FilterMenu,
  injectDataTable,
  provideDataTable,
  Toolbar,
} from '@space/ui-entity';

import { PERM } from '../../core/permissions/perm-keys';
import { SuppliersApi } from './data-access/suppliers.api';
import { SupplierRow } from './data-access/suppliers.models';
import { SupplierFormModal } from './supplier-form-modal';

/**
 * Suppliers (`/suppliers`) — who the laboratory buys from.
 *
 * A directory, not a ledger: no balance here. A row opens the supplier's page,
 * which shows what was spent with it and the expenses that name it. Deleting a
 * supplier keeps its name on those expenses; retiring one (`isActive` off)
 * keeps it here while the expense form stops offering it.
 *
 * Sorted by name on the server (its `default_sort`), so nothing is declared here.
 */
@Component({
  selector: 'app-suppliers-page',
  templateUrl: './suppliers-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    DateRangeFilter,
    Select,
    Option,
    Btn,
    Badge,
    HasPermDirective,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SupplierRow>({
      fetch: (query) => inject(SuppliersApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'lis.suppliers.fields.code', fixed: true },
        { key: 'name', labelKey: 'lis.suppliers.fields.name' },
        { key: 'phone', labelKey: 'lis.suppliers.fields.phone', hideable: true },
        { key: 'taxNumber', labelKey: 'lis.suppliers.fields.taxNumber', hideable: true },
        { key: 'isActive', labelKey: 'lis.suppliers.fields.isActive' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'lis.suppliers.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'createdAt'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'lis.suppliers.emptyTitle',
          descriptionKey: 'lis.suppliers.emptyHint',
          actions: [
            {
              labelKey: 'lis.suppliers.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.suppliersCreate,
              run: () => inject(ModalService).open(SupplierFormModal, { data: { value: 'new' } }, 'top'),
            },
          ],
        },
        filtered: {
          titleKey: 'lis.suppliers.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SuppliersPage {
  protected readonly PERM = PERM;

  private readonly api = inject(SuppliersApi);
  private readonly store = injectDataTable<SupplierRow>();
  private readonly router = inject(Router);
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit: `?supplier=new` or `?supplier=<id>`. */
  protected readonly supplierRoute = injectModalHost().bind({
    param: 'supplier',
    open: (value: unknown) => {
      const ref = this.modalService.open(SupplierFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** A row opens the supplier's page: its details, its spending, its expenses. */
  protected open(row: SupplierRow): void {
    void this.router.navigate(['/suppliers', row._id]);
  }

  /** Soft delete. The expenses that name it keep its name; it can be restored. */
  protected remove(row: SupplierRow): void {
    void this.confirm
      .ask({
        titleKey: 'lis.suppliers.deleteTitle',
        messageKey: 'lis.suppliers.deleteMessage',
        color: 'error',
        action: () => this.api.remove(row._id),
      })
      .then((ok) => {
        if (!ok) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('lis.suppliers.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
