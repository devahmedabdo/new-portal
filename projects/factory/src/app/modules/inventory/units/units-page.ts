import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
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
import { UnitsApi } from '../data-access/inventory.api';
import { UnitRow, usableValue } from '../data-access/inventory.models';
import { UnitFormModal } from './unit-form-modal';

/**
 * Units of measure (`/inventory/units`) — what every quantity in the ERP means.
 *
 * The table is grouped mentally by dimension rather than physically: the
 * dimension filter is the one that matters, because two units only convert into
 * each other when they share one.
 *
 * The base unit of each dimension is badged, since `factorToBase` on every other
 * row is expressed against it. Deleting a unit any item references is refused
 * server-side — the item quantities would be denominated in something that no
 * longer exists.
 */
@Component({
  selector: 'app-units-page',
  templateUrl: './units-page.html',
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
    provideDataTable<UnitRow>({
      fetch: (query) => inject(UnitsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'symbol', labelKey: 'factory.units.fields.symbol', hideable: true },
        { key: 'dimension', labelKey: 'factory.units.fields.dimension' },
        { key: 'factorToBase', labelKey: 'factory.units.fields.factorToBase' },
        { key: 'precision', labelKey: 'factory.units.fields.precision', hideable: true },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Matches `code`, `name.ar`, `name.en` and `symbol` server-side.
      search: { placeholder: 'factory.units.searchPlaceholder' },
      filter: { active: true, columns: ['dimension', 'isBase', 'isActive'] },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.units.emptyTitle',
          descriptionKey: 'factory.units.emptyHint',
          actions: [
            {
              labelKey: 'factory.units.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.unitsCreate,
              run: () => inject(ModalRouteService).openParam('unit', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.units.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class UnitsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(UnitsApi);
  private readonly store = injectDataTable<UnitRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Deep-linkable create/edit modal: `?unit=new` or `?unit=<id>`. */
  protected readonly unitRoute = injectModalHost().bind({
    param: 'unit',
    open: (value: unknown) => {
      const ref = this.modalService.open(UnitFormModal, { data: { value } }, 'top');
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  /**
   * Deleting a base unit is worth its own warning: every other unit in the
   * dimension states its factor against it, so the dimension loses its anchor.
   * The server refuses anyway once an item references it, but a base unit
   * nothing references yet CAN be deleted, and that is the case worth pausing
   * on.
   */
  protected remove(row: UnitRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.units.deleteTitle',
        messageKey: row.isBase
          ? 'factory.units.deleteBaseMessage'
          : 'factory.units.deleteMessage',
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
              message: this.transloco.translate('factory.units.deleted'),
              type: 'error',
            });
            this.store.revalidate();
          });
      });
  }
}
