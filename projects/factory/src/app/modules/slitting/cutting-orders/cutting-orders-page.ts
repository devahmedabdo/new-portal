import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
import { LotLabelsModal } from '../../inventory/stock-lots/lot-labels-modal';
import { StockLotsApi } from '../../inventory/data-access/stock.api';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { CuttingOrdersApi } from '../data-access/slitting.api';
import {
  canPostCut,
  canReverseCut,
  cutIsEditable,
  cutTone,
  CuttingOrderEnums,
  CuttingOrderRow,
  fitsWidth,
  outputWeightOf,
  parentWidthOf,
  rollCountOf,
  trimWidthOf,
  usedWidthOf,
  yieldPercentOf,
  yieldTone,
} from '../data-access/slitting.models';
import { CuttingOrderFormModal } from './cutting-order-form-modal';

/**
 * The cuts (`/slitting/cutting-orders`) — every jumbo that went to the slitter.
 *
 * ## The width figures are computed HERE, from the lines
 *
 * `GET /cutting-orders` does not attach them: the list is a paginated read and
 * the yield needs the parent's weight, which the list's populate does not carry.
 * So the widths — used, trim, roll count, and the fit — are derived in this
 * component from `lines` and the parent's width, and the **weight-based** yield
 * is shown only where the snapshot exists, which is a posted cut.
 *
 * That asymmetry is deliberate rather than a gap: a draft's yield would be a
 * projection, and printing a projection in the same column as a fact is how a
 * report starts lying. The projection lives in the form, where it is labelled
 * as a preview.
 *
 * ## Post and Reverse are one permission, and it is not `update`
 *
 * Keying a cut and committing a reel to the slitter are two acts — the same
 * split the weighbridge and the journal make. Both are gated on
 * `erp_cutting_orders:post`.
 *
 * ## A posted cut offers Reverse, never Edit
 *
 * It has issued a reel and created rolls; the server refuses the PATCH.
 *
 * ## `?parentLotId=` pre-selects the reel
 *
 * The lot screen links here with it, so "slit this reel" is one click rather
 * than a search in a picker.
 */
@Component({
  selector: 'app-cutting-orders-page',
  templateUrl: './cutting-orders-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<CuttingOrderRow>({
      fetch: (query) => inject(CuttingOrdersApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'parentLot', labelKey: 'factory.cuttingOrders.fields.parentLot' },
        { key: 'cuttingDate', labelKey: 'factory.cuttingOrders.fields.cuttingDate' },
        { key: 'cuttingPattern', labelKey: 'factory.cuttingPatterns.title', hideable: true },
        { key: 'rollCount', labelKey: 'factory.cuttingOrders.fields.rollCount' },
        { key: 'usedWidth', labelKey: 'factory.cuttingOrders.fields.usedWidth' },
        { key: 'trimWidth', labelKey: 'factory.cuttingOrders.fields.trimWidth' },
        { key: 'yieldPercent', labelKey: 'factory.cuttingOrders.fields.yieldPercent' },
        { key: 'machine', labelKey: 'factory.machines.title', hideable: true },
        { key: 'cuttingStatus', labelKey: 'factory.cuttingOrders.fields.cuttingStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.cuttingOrders.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['cuttingStatus', 'cuttingPatternId', 'machineId', 'cuttingDate'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.cuttingOrders.emptyTitle',
          descriptionKey: 'factory.cuttingOrders.emptyHint',
          actions: [
            {
              labelKey: 'factory.cuttingOrders.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.cuttingOrdersCreate,
              run: () => inject(ModalRouteService).openParam('cut', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.cuttingOrders.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class CuttingOrdersPage {
  protected readonly PERM = PERM;
  protected readonly tone = cutTone;
  protected readonly yieldTone = yieldTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = cutIsEditable;
  protected readonly canPost = canPostCut;
  protected readonly canReverse = canReverseCut;

  private readonly api = inject(CuttingOrdersApi);
  private readonly store = injectDataTable<CuttingOrderRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<CuttingOrderEnums>({ statuses: [] });

  /**
   * Which row's labels are being fetched, so only that button spins.
   *
   * The rolls are not carried on the order — it holds their ids — so opening
   * the dialog costs one round trip.
   */
  protected readonly labelling = signal<string | null>(null);

  private readonly lotsApi = inject(StockLotsApi);

  /**
   * Open one record's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL: raising a cut is a reel and one width, while planning one is a conversation with the server about what fits and what is left as trim. A dialog
   * holding both jobs asked for answers nobody had yet.
   */
  protected openCut(row: CuttingOrderRow): void {
    void this.router.navigate(['/slitting/cutting-orders', row._id]);
  }

  protected readonly cutRoute = injectModalHost().bind({
    param: 'cut',
    open: (value: unknown) => {
      // The lot screen links here with `?parentLotId=`, so "slit this reel" is
      // one click rather than a search in a picker.
      const parentLotId = this.route.snapshot.queryParamMap.get('parentLotId') ?? undefined;

      const ref = this.modalService.open(
        CuttingOrderFormModal,
        { data: { value, parentLotId } },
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

  /**
   * The reel's width: its snapshot where the cut is posted, the lot as it stands
   * otherwise.
   *
   * A posted cut must read its snapshot — correcting the reel's recorded width
   * next month must not re-yield a cut already made.
   */
  protected parentWidth(row: CuttingOrderRow): number {
    return Number(row.parentWidth) || parentWidthOf(row.parentLot);
  }

  protected usedWidth(row: CuttingOrderRow): number {
    return usedWidthOf(row.lines);
  }

  protected rollCount(row: CuttingOrderRow): number {
    return rollCountOf(row.lines);
  }

  /** Negative when the pattern overruns. Shown as such, never clamped. */
  protected trimWidth(row: CuttingOrderRow): number {
    return trimWidthOf(this.usedWidth(row), this.parentWidth(row));
  }

  /** A draft that would be refused: worth spotting from the list. */
  protected overruns(row: CuttingOrderRow): boolean {
    const parent = this.parentWidth(row);
    return Boolean(parent) && !fitsWidth(this.usedWidth(row), parent);
  }

  /**
   * The weight yield — only where the parent's weight was snapshotted.
   *
   * `null` on a draft, and the column shows a dash. The alternative would be to
   * fetch every parent lot to project it, which is a projection in a column of
   * facts.
   */
  protected yieldPercent(row: CuttingOrderRow): number | null {
    const weight = Number(row.parentWeight) || 0;
    if (!weight) return null;
    const width = this.parentWidth(row);
    return yieldPercentOf(outputWeightOf(row.lines, width, weight), weight);
  }

  /**
   * Labels for every roll this cut produced.
   *
   * The rolls are fetched by their PARENT rather than by the ids on the order's
   * lines: one request instead of one per roll, and it reads the same thing the
   * trace graph does. A reel is slit once, so a jumbo's children are exactly
   * this cut's output — a second cut on the same reel is refused.
   *
   * The dialog opens with what came back. An empty answer is a toast rather
   * than an empty dialog: it means the cut posted but its lots are gone, which
   * somebody needs told rather than shown as a blank sheet.
   */
  protected printRollLabels(row: CuttingOrderRow): void {
    this.labelling.set(row._id);
    this.lotsApi
      .children(row.parentLotId, { limit: 200 })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (page) => {
          this.labelling.set(null);
          const rolls = page.items ?? [];
          if (!rolls.length) {
            this.toaster.show({
              icon: 'x',
              message: this.transloco.translate('factory.labels.nothingSelected'),
              type: 'error',
            });
            return;
          }
          this.modalService.open(LotLabelsModal, { data: { lots: rolls } }, 'top');
        },
        error: () => this.labelling.set(null),
      });
  }

  /** The jumbo leaves the store, the rolls come into existence. */
  protected post(row: CuttingOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.postTitle',
        messageKey: 'factory.cuttingOrders.postMessage',
        color: 'success',
        action: () =>
          this.api
            .post(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.cuttingOrders.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Reverses both movements. The order stays, marked reversed. */
  protected reverse(row: CuttingOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.reverseTitle',
        messageKey: 'factory.cuttingOrders.reverseMessage',
        color: 'warning',
        action: () =>
          this.api
            .reverse(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'undo',
          message: this.transloco.translate('factory.cuttingOrders.reversed'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: CuttingOrderRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.cuttingOrders.deleteTitle',
        messageKey: 'factory.cuttingOrders.deleteMessage',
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
          message: this.transloco.translate('factory.cuttingOrders.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
