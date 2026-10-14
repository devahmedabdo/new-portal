import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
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
import {
  Badge,
  Btn,
  Option,
  Select,
  ToastService,
  TooltipDirective,
} from '@space/ui';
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

import { PERM } from '../../../core/permissions/perm-keys';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { CostSheetsApi } from '../data-access/costing.api';
import {
  canApprove,
  canProcess,
  CostSheetEnums,
  CostSheetRow,
  sheetIsEditable,
  sheetTone,
  unfilledKeyedLines,
  varianceTone,
  yieldPercentOf,
} from '../data-access/costing.models';
import { CostSheetFormModal } from './cost-sheet-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * Cost sheets (`/costing/cost-sheets`) — what each batch actually cost.
 *
 * ## Cost per unit leads, because it is what the screen is opened for
 *
 * Over the GOOD output, never the plan: a batch that made 900 of 1,000 costs
 * more per tonne, and a per-planned-tonne column would flatter every failed
 * batch.
 *
 * ## A variance is coloured by DIRECTION, and an underrun is not good news
 *
 * Spending less than planned usually means the batch made less than planned at
 * the same rate, which is the opposite of a saving. So an overrun reads as an
 * error and an underrun as a warning — never as success.
 *
 * ## `wasteCost` is its own column and is never added to the total
 *
 * The material is already in the total, having been issued. This is the same
 * money looked at as a loss, and summing the two is the double-count production
 * execution made once with its third movement.
 *
 * ## A sheet with an unfilled keyed line is flagged
 *
 * An `actual`-basis component carries no rate and nothing can derive its
 * figure. Left at zero it silently understates the cost per ton, so the row
 * says so rather than looking finished.
 */
@Component({
  selector: 'app-cost-sheets-page',
  templateUrl: './cost-sheets-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    RouterLink,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    DateRangeFilter,
    Option,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<CostSheetRow>({
      fetch: (query) => inject(CostSheetsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'productionOrder', labelKey: 'factory.productionOrders.title' },
        { key: 'product', labelKey: 'factory.costSheets.fields.product' },
        { key: 'costDate', labelKey: 'factory.costSheets.fields.costDate' },
        { key: 'producedQuantity', labelKey: 'factory.costSheets.fields.produced' },
        { key: 'costPerUnit', labelKey: 'factory.costSheets.fields.costPerUnit' },
        { key: 'actualTotal', labelKey: 'factory.costSheets.fields.actualTotal' },
        { key: 'variance', labelKey: 'factory.costSheets.fields.variance' },
        { key: 'wasteCost', labelKey: 'factory.costSheets.fields.wasteCost', hideable: true },
        { key: 'sheetStatus', labelKey: 'factory.costSheets.fields.sheetStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.costSheets.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['sheetStatus', 'productId', 'productionLineId', 'costDate'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.costSheets.emptyTitle',
          descriptionKey: 'factory.costSheets.emptyHint',
          actions: [
            {
              labelKey: 'factory.costSheets.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.costSheetsCreate,
              run: () => inject(ModalRouteService).openParam('sheet', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.costSheets.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CostSheetsPage {
  protected readonly PERM = PERM;
  protected readonly tone = sheetTone;
  protected readonly varianceTone = varianceTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = sheetIsEditable;
  protected readonly canProcess = canProcess;
  protected readonly canApprove = canApprove;
  protected readonly yieldOf = yieldPercentOf;

  private readonly api = inject(CostSheetsApi);
  private readonly store = injectDataTable<CostSheetRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<CostSheetEnums>({
    statuses: [],
    sources: [],
    componentTypes: [],
    bases: [],
  });

  protected readonly sheetRoute = injectModalHost().bind({
    param: 'sheet',
    open: (value: unknown) => {
      // The production-order screen links here with `?orderId=`, so costing a
      // finished batch is one click rather than a search in a picker.
      const orderId = this.route.snapshot.queryParamMap.get('orderId') ?? undefined;

      const ref = this.modalService.open(
        CostSheetFormModal,
        { data: { value, orderId } },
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

  /** A sheet nobody has run the arithmetic on yet. */
  protected notProcessed(row: CostSheetRow): boolean {
    return !row.processedAt;
  }

  /**
   * A keyed line still at zero.
   *
   * The cost per ton is understated by exactly that much, and the row says so
   * rather than looking finished — the sheet cannot know the figure, so a human
   * has to notice.
   */
  protected hasUnfilled(row: CostSheetRow): boolean {
    return unfilledKeyedLines(row).length > 0;
  }

  /** Recomputes from the ledger, the runs and the catalogue as they stand. */
  protected process(row: CostSheetRow): void {
    this.api
      .process(row._id, {})
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.costSheets.processed'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Freezes the figures. Refused before the sheet has been processed. */
  protected approve(row: CostSheetRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.costSheets.approveTitle',
        messageKey: 'factory.costSheets.approveMessage',
        color: 'success',
        action: () =>
          this.api
            .approve(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.costSheets.approved'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: CostSheetRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.costSheets.deleteTitle',
        messageKey: 'factory.costSheets.deleteMessage',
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
          message: this.transloco.translate('factory.costSheets.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
