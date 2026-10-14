import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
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
import { WasteTypesApi } from '../data-access/manufacturing.api';
import {
  WasteTypeEnums,
  WasteTypeRow,
  wasteTone,
  usableValue,
} from '../data-access/manufacturing.models';
import { WasteTypeFormModal } from './waste-type-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Waste types (`/manufacturing/waste-types`) — what comes off the process that
 * is not product.
 *
 * ## `isRecoverable` is the column that changes arithmetic, so it leads
 *
 * Re-pulped broke is not lost material; it is material that went round twice.
 * Counting it as waste understates yield and overstates cost, so phase 8 reads
 * this flag, and a recoverable type **must** name the item it goes back in as —
 * otherwise the material leaves the ledger at the moment it is recovered.
 *
 * The screen shows the item beside the flag for exactly that reason: a
 * recoverable type with no item is the misconfiguration worth spotting.
 */
@Component({
  selector: 'app-waste-types-page',
  templateUrl: './waste-types-page.html',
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
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<WasteTypeRow>({
      fetch: (query) => inject(WasteTypesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'category', labelKey: 'factory.wasteTypes.fields.category' },
        { key: 'isRecoverable', labelKey: 'factory.wasteTypes.fields.recoverable' },
        { key: 'item', labelKey: 'factory.wasteTypes.fields.item' },
        {
          key: 'disposalCostPerUnit',
          labelKey: 'factory.wasteTypes.fields.disposalCost',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.wasteTypes.searchPlaceholder' },
      filter: { active: true, columns: ['category', 'isRecoverable', 'isActive'] },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.wasteTypes.emptyTitle',
          descriptionKey: 'factory.wasteTypes.emptyHint',
          actions: [
            {
              labelKey: 'factory.wasteTypes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.wasteTypesCreate,
              run: () => inject(ModalRouteService).openParam('waste', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.wasteTypes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class WasteTypesPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;
  protected readonly tone = wasteTone;

  private readonly api = inject(WasteTypesApi);
  private readonly store = injectDataTable<WasteTypeRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<WasteTypeEnums>({ categories: [] });

  protected readonly wasteRoute = injectModalHost().bind({
    param: 'waste',
    open: (value: unknown) => {
      const ref = this.modalService.open(WasteTypeFormModal, { data: { value } }, 'top');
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

  /**
   * The misconfiguration worth spotting: recoverable, with nothing to recover
   * it INTO. The server refuses it on save, but a row created before the rule —
   * or through an import — reads as normal until somebody looks.
   */
  protected isOrphanRecoverable(row: WasteTypeRow): boolean {
    return row.isRecoverable && !row.itemId;
  }

  protected toggleActive(row: WasteTypeRow): void {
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

  protected remove(row: WasteTypeRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.wasteTypes.deleteTitle',
        messageKey: 'factory.wasteTypes.deleteMessage',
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
          message: this.transloco.translate('factory.wasteTypes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
