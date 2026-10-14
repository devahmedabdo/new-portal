import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { DatePipe } from '@angular/common';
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
import { Badge, Btn, Option, SaControl, Select, ToastService, TooltipDirective } from '@space/ui';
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
import { StockLotsApi } from '../data-access/stock.api';
import {
  formatQuantity,
  LotQcStatus,
  qcTone,
  StockLotEnums,
  StockLotRow,
} from '../data-access/stock.models';
import { LotLabelsModal } from './lot-labels-modal';
import { StockLotFormModal } from './stock-lot-form-modal';

/**
 * The reel and batch register (`/inventory/stock-lots`) — which reel, where it
 * is, and what is left of it.
 *
 * ## `initialQuantity` is not stock, and the table must not imply that it is
 *
 * A lot is an identity, not a balance. `initialQuantity` is what the parcel
 * weighed when it was created and never changes; `remainingQuantity` is derived
 * from the movements on every read. A brand-new lot therefore shows 2,850 kg
 * initial and **0 remaining**, which is correct — creating a lot and filling it
 * are two acts, and the second is a movement.
 *
 * So the two are shown as a pair with a progress bar between them. One column
 * would silently mean whichever the endpoint happened to send.
 *
 * ## Neither derived field can be sorted or filtered
 *
 * They are computed after the page is read, so the data-table's column filters
 * deliberately do not offer them. "Which lots have stock" is
 * `GET /stock-lots/available`, which the movement form uses.
 *
 * ## This doubles as the quality worklist
 *
 * Filtered to `qcStatus=pending` it is the screen a quality controller lives in,
 * with approve / reject / hold as row actions. Those need
 * `stockLotsUpdate` — phase 5 gives inspections their own module and an
 * `approve` code of their own.
 */
@Component({
  selector: 'app-stock-lots-page',
  templateUrl: './stock-lots-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    SaControl,
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<StockLotRow>({
      fetch: (query) => inject(StockLotsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'item', labelKey: 'factory.items.title' },
        { key: 'measured', labelKey: 'factory.stockLots.fields.measured' },
        { key: 'remaining', labelKey: 'factory.stockLots.fields.remaining' },
        { key: 'warehouse', labelKey: 'factory.warehouses.title' },
        { key: 'location', labelKey: 'factory.stockLots.fields.location', hideable: true },
        { key: 'qcStatus', labelKey: 'factory.stockLots.fields.qcStatus' },
        { key: 'producedAt', labelKey: 'factory.stockLots.fields.producedAt', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // `code`, `barcode`, `supplierLotNo`, `location` and `measured.grade`
      // server-side — so a reel number, a label or a grade all find it.
      search: { placeholder: 'factory.stockLots.searchPlaceholder' },
      filter: {
        active: true,
        // `remainingQuantity` is absent on purpose — it is derived, so the
        // server cannot filter on it.
        columns: ['itemId', 'warehouseId', 'lotType', 'qcStatus'],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.stockLots.emptyTitle',
          descriptionKey: 'factory.stockLots.emptyHint',
          actions: [
            {
              labelKey: 'factory.stockLots.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.stockLotsCreate,
              run: () => inject(ModalRouteService).openParam('lot', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.stockLots.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class StockLotsPage {
  protected readonly PERM = PERM;
  protected readonly quantity = formatQuantity;
  protected readonly qcTone = qcTone;

  private readonly api = inject(StockLotsApi);
  private readonly store = injectDataTable<StockLotRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<StockLotEnums>({ types: [], qcStatuses: [] });

  /** The scan box. A gun types a string and presses enter; that is the whole UX. */
  protected readonly scanning = signal(false);

  /**
   * The rows the table is currently showing — what "print labels" prints.
   *
   * The CURRENT PAGE, not the whole filtered set, and that is deliberate: the
   * button says how many, and a number that matches what is on screen is one
   * somebody can check before spending a roll of label stock. Printing an
   * unseen 2,000 because a filter was wider than it looked is the mistake this
   * avoids.
   */
  protected readonly listed = computed(() => this.store.items() ?? []);

  /**
   * Open one lot's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split is the
   * point: a lot is opened by whoever receives the parcel — item, weight, hall —
   * while measuring it is a separate job done later with an instrument in hand,
   * and it needs the item's specification on screen beside the readings. A modal
   * holding both asked one person for twenty-five fields, ten of which were
   * readings nobody had taken yet.
   */
  protected openLot(row: StockLotRow): void {
    void this.router.navigate(['/inventory/stock-lots', row._id]);
  }

  /** `?lot=new` only — the create modal. Editing lives on the page above. */
  protected readonly lotRoute = injectModalHost().bind({
    param: 'lot',
    open: (value: unknown) => {
      const ref = this.modalService.open(StockLotFormModal, { data: { value } }, 'top');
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
   * How full the lot still is, as a percentage.
   *
   * Two adjacent numbers do not read; a bar does. Clamped because a lot issued
   * slightly over its initial quantity (an adjustment, a re-weigh) would
   * otherwise render past the end of its track.
   */
  protected fillPercent(row: StockLotRow): number {
    if (!row.initialQuantity) return 0;
    const ratio = (row.remainingQuantity / row.initialQuantity) * 100;
    return Math.max(0, Math.min(100, Math.round(ratio)));
  }

  /** A one-line summary of the actuals — gsm, width, grade. */
  protected measuredSummary(row: StockLotRow): string {
    const m = row.measured;
    if (!m) return '—';
    const parts: string[] = [];
    if (m.grade) parts.push(m.grade);
    if (m.gsm) parts.push(`${m.gsm} g/m²`);
    if (m.width) parts.push(`${m.width} mm`);
    if (m.moisture != null) parts.push(`${m.moisture}%`);
    return parts.length ? parts.join(' · ') : '—';
  }

  /**
   * Opens the label dialog for a set of lots.
   *
   * Everything goes through here — the row button, the toolbar button and the
   * cutting order's "print the rolls" — so the preview, the copy count and the
   * clamp have exactly one implementation.
   */
  protected printLabels(lots: StockLotRow[]): void {
    if (!lots.length) return;
    this.modalService.open(LotLabelsModal, { data: { lots } }, 'top');
  }

  /** Labels for every row on screen. */
  protected printListed(): void {
    this.printLabels(this.listed());
  }

  /**
   * Open the traceability graph for a lot.
   *
   * Navigated rather than linked, for the reason in the template: the row
   * needs `stopPropagation()` and that kills a `routerLink` on the same
   * element. The scan path below lands on this same route.
   */
  protected openTrace(row: { _id: string }): void {
    void this.router.navigate(['/inventory/stock-lots', row._id, 'trace']);
  }

  /** Follows the scan to the lot it found. A miss is a toast, not a blank page. */
  protected scan(barcode: string): void {
    const code = barcode?.trim();
    if (!code) return;

    this.scanning.set(true);
    this.api
      .scan(code)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (lot) => {
          this.scanning.set(false);
          void this.router.navigate(['/inventory/stock-lots', lot._id, 'trace']);
        },
        error: () => {
          this.scanning.set(false);
          this.toaster.show({
            icon: 'x',
            message: this.transloco.translate('factory.stockLots.scanMiss', {
              code,
            }),
            type: 'error',
          });
        },
      });
  }

  /**
   * The quality decision.
   *
   * Rejecting is confirmed and the others are not: a rejection takes the lot out
   * of production, and it is the one of the three that a mis-click makes
   * expensive. The server stamps who and when.
   */
  protected decide(row: StockLotRow, qcStatus: LotQcStatus): void {
    // The REQUEST, not the subscription: a rejection hands it to the confirm
    // dialog, which owns the wait and shows a refusal in place, while the other
    // decisions run it here. One definition either way.
    const decision = () =>
      this.api.update(row._id, { qcStatus }).pipe(takeUntilDestroyed(this.destroyRef));

    const announce = () => {
      this.toaster.show({
        icon: qcStatus === 'rejected' ? 'x' : 'check',
        message: this.transloco.translate('factory.stockLots.qcSaved', {
          status: this.transloco.translate(`factory.lotQcStatus.${qcStatus}`),
        }),
        type: qcStatus === 'rejected' ? 'error' : 'success',
      });
      this.store.revalidate();
    };

    if (qcStatus !== 'rejected') {
      decision().subscribe(announce);
      return;
    }

    void this.confirm
      .ask({
        titleKey: 'factory.stockLots.rejectTitle',
        messageKey: 'factory.stockLots.rejectMessage',
        color: 'error',
        action: decision,
      })
      .then((done) => {
        if (done) announce();
      });
  }

  /**
   * Refused server-side once the lot has posted movements — they would name a
   * lot that no longer lists, which breaks every trace through it. The button is
   * hidden in that case, and the 422 is handled anyway.
   */
  protected remove(row: StockLotRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.stockLots.deleteTitle',
        messageKey: 'factory.stockLots.deleteMessage',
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
          message: this.transloco.translate('factory.stockLots.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }

  /** A lot with any movement is history and cannot be removed. */
  protected canDelete(row: StockLotRow): boolean {
    return !row.sourceMovementId && row.remainingQuantity === 0;
  }
}
