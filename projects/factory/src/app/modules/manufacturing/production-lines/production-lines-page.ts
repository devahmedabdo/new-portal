import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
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
import { Btn, Option, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { ProductionLinesApi } from '../data-access/manufacturing.api';
import { formatQuantity, ProductionLineRow, usableValue } from '../data-access/manufacturing.models';
import { ProductionLineFormModal } from './production-line-form-modal';

/**
 * Production lines (`/manufacturing/production-lines`) — the unit a production
 * order is placed on.
 *
 * The capacity columns are **planning figures**, and the screen says so rather
 * than styling them as limits: nothing refuses an order that exceeds them,
 * because a mill routinely runs over its nameplate for a shift. Showing them as
 * a hard ceiling would misdescribe the factory.
 *
 * Deleting is refused once a line has machines — retiring (`isActive`) is the
 * ordinary path, and it keeps every past run readable.
 */
@Component({
  selector: 'app-production-lines-page',
  templateUrl: './production-lines-page.html',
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
    provideDataTable<ProductionLineRow>({
      fetch: (query) => inject(ProductionLinesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'capacityPerHour', labelKey: 'factory.productionLines.fields.capacity' },
        { key: 'gsm', labelKey: 'factory.productionLines.fields.gsmRange', hideable: true },
        { key: 'maxWidth', labelKey: 'factory.productionLines.fields.maxWidth', hideable: true },
        { key: 'outputWarehouse', labelKey: 'factory.warehouses.title', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.productionLines.searchPlaceholder' },
      filter: { active: true, columns: ['isActive', 'departmentId'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.productionLines.emptyTitle',
          descriptionKey: 'factory.productionLines.emptyHint',
          actions: [
            {
              labelKey: 'factory.productionLines.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.productionLinesCreate,
              run: () => inject(ModalRouteService).openParam('line', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.productionLines.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ProductionLinesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly quantity = formatQuantity;

  private readonly api = inject(ProductionLinesApi);
  private readonly store = injectDataTable<ProductionLineRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly lineRoute = injectModalHost().bind({
    param: 'line',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        ProductionLineFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /** The gsm band, as one cell — two columns for one range reads as two facts. */
  protected gsmRange(row: ProductionLineRow): string {
    if (row.minGsm == null && row.maxGsm == null) return '—';
    return `${row.minGsm ?? '…'} – ${row.maxGsm ?? '…'}`;
  }

  /** Retiring, which is the ordinary path once a line has machines. */
  protected toggleActive(row: ProductionLineRow): void {
    this.api
      .update(row._id, { isActive: !row.isActive })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.common.saved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Refused server-side once the line has machines. */
  protected remove(row: ProductionLineRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.productionLines.deleteTitle',
        messageKey: 'factory.productionLines.deleteMessage',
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
          message: this.transloco.translate('factory.productionLines.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
