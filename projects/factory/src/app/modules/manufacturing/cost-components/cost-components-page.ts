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
import { CostComponentsApi } from '../data-access/manufacturing.api';
import {
  CostComponentEnums,
  CostComponentRow,
  rateIsRequired,
  usableValue,
} from '../data-access/manufacturing.models';
import { CostComponentFormModal } from './cost-component-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Cost components (`/manufacturing/cost-components`) — what a produced tonne is
 * charged for, and on what basis.
 *
 * ## The basis is the column that matters, not the rate
 *
 * `per_output_unit`, `per_machine_hour`, `per_order` and the rest each multiply
 * something different. Two components with the same rate and different bases
 * produce different numbers, so the basis is shown beside every rate rather than
 * hidden behind an edit.
 *
 * ## An `actual` component has no rate, and that is not a blank
 *
 * Its figure comes from the ledger — a rate there would be a second answer to a
 * question the books already answer. Every other basis without a rate is a
 * different thing entirely: a component that silently contributes nothing, whose
 * share of the cost gets blamed on whichever component DID have one. The screen
 * distinguishes them.
 */
@Component({
  selector: 'app-cost-components-page',
  templateUrl: './cost-components-page.html',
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
    provideDataTable<CostComponentRow>({
      fetch: (query) => inject(CostComponentsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'name', labelKey: 'factory.common.fields.name' },
        { key: 'componentType', labelKey: 'factory.costComponents.fields.componentType' },
        { key: 'basis', labelKey: 'factory.costComponents.fields.basis' },
        { key: 'rate', labelKey: 'factory.costComponents.fields.rate' },
        {
          key: 'productionLine',
          labelKey: 'factory.productionLines.title',
          hideable: true,
        },
        { key: 'isActive', labelKey: 'factory.common.fields.usable' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.costComponents.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['componentType', 'basis', 'productionLineId', 'isActive'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.costComponents.emptyTitle',
          descriptionKey: 'factory.costComponents.emptyHint',
          actions: [
            {
              labelKey: 'factory.costComponents.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.costComponentsCreate,
              run: () => inject(ModalRouteService).openParam('component', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.costComponents.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CostComponentsPage {
  protected readonly PERM = PERM;
  protected readonly usable = usableValue;

  private readonly api = inject(CostComponentsApi);
  private readonly store = injectDataTable<CostComponentRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<CostComponentEnums>({ types: [], bases: [] });

  protected readonly componentRoute = injectModalHost().bind({
    param: 'component',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        CostComponentFormModal,
        { data: { value } },
        'top',
      );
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

  /** Its figure comes from the ledger — no rate is correct here, not missing. */
  protected fromLedger(row: CostComponentRow): boolean {
    return !rateIsRequired(row.basis);
  }

  /**
   * A rated basis with no rate: the component contributes nothing to a planned
   * cost, and the variance lands on whichever component did have one.
   */
  protected rateMissing(row: CostComponentRow): boolean {
    return rateIsRequired(row.basis) && row.rate == null;
  }

  protected toggleActive(row: CostComponentRow): void {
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

  protected remove(row: CostComponentRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.costComponents.deleteTitle',
        messageKey: 'factory.costComponents.deleteMessage',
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
          message: this.transloco.translate('factory.costComponents.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
