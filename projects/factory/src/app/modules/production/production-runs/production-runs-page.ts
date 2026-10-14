import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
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
import { Observable } from 'rxjs';

import { PERM } from '../../../core/permissions/perm-keys';
import { formatQuantity } from '../../manufacturing/data-access/manufacturing.models';
import { ProductionRunsApi } from '../data-access/production.api';
import {
  canPostRun,
  canReverseRun,
  ProductionRunEnums,
  ProductionRunRow,
  runIsEditable,
  runTone,
} from '../data-access/production.models';
import { ProductionRunFormModal } from './production-run-form-modal';

/**
 * The shift log (`/production/production-runs`) — every sheet the floor has
 * filled in.
 *
 * ## Post and Reverse are one permission, and it is not `update`
 *
 * Keying a sheet and committing it to the ledger are two acts, routinely two
 * people — the same split the weighbridge and the journal make. Both buttons are
 * gated on `erp_production_runs:post`.
 *
 * ## A posted run offers Reverse, never Edit
 *
 * It has moved material out of the store and a reel into it. The server refuses
 * the PATCH, so offering it would be offering a save that fails.
 *
 * ## `?orderId=` pre-selects the order
 *
 * The board links here with it, so "record a run against this order" is one
 * click rather than a search in a picker.
 */
@Component({
  selector: 'app-production-runs-page',
  templateUrl: './production-runs-page.html',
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
    Btn,
    Badge,
    TooltipDirective,
    HasPermDirective,
    LocalizedPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<ProductionRunRow>({
      fetch: (query) => inject(ProductionRunsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'productionOrder', labelKey: 'factory.productionOrders.title' },
        { key: 'productionStage', labelKey: 'factory.productionStages.title' },
        { key: 'startedAt', labelKey: 'factory.productionRuns.fields.startedAt' },
        { key: 'produced', labelKey: 'factory.productionRuns.fields.produced' },
        { key: 'waste', labelKey: 'factory.productionOrders.fields.waste', hideable: true },
        { key: 'machine', labelKey: 'factory.machines.title', hideable: true },
        { key: 'runStatus', labelKey: 'factory.productionRuns.fields.runStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.productionRuns.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['runStatus', 'productionOrderId', 'productionStageId', 'machineId'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.productionRuns.emptyTitle',
          descriptionKey: 'factory.productionRuns.emptyHint',
          actions: [
            {
              labelKey: 'factory.productionRuns.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.productionRunsCreate,
              run: () => inject(ModalRouteService).openParam('run', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.productionRuns.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class ProductionRunsPage {
  protected readonly PERM = PERM;
  protected readonly tone = runTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = runIsEditable;
  protected readonly canPost = canPostRun;
  protected readonly canReverse = canReverseRun;

  private readonly api = inject(ProductionRunsApi);
  private readonly store = injectDataTable<ProductionRunRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<ProductionRunEnums>({ statuses: [] });

  /**
   * Open one sheet's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split follows
   * the shift: a run is STARTED with an order, a stage and a machine, and the
   * consumptions, the reels, the broke and every declared reading accumulate
   * over the hours that follow. A dialog demanding all of it at once was one
   * nobody could open at the right moment.
   */
  protected openRun(row: ProductionRunRow): void {
    void this.router.navigate(['/production/production-runs', row._id]);
  }

  protected readonly runRoute = injectModalHost().bind({
    param: 'run',
    open: (value: unknown) => {
      // The board links here with `?orderId=`, so recording a run against a
      // known order is one click rather than a search in a picker.
      const orderId = this.route.snapshot.queryParamMap.get('orderId') ?? undefined;

      const ref = this.modalService.open(
        ProductionRunFormModal,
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

  /** What the sheet made, summed for the list. */
  protected produced(row: ProductionRunRow): number {
    return (row.outputs ?? []).reduce(
      (total, output) => total + (Number(output.quantity) || 0),
      0,
    );
  }

  protected wasted(row: ProductionRunRow): number {
    return (row.wastes ?? []).reduce(
      (total, waste) => total + (Number(waste.quantity) || 0),
      0,
    );
  }

  /**
   * Runs a row action through the confirm dialog, which owns the wait.
   *
   * The work is handed to `ask({ action })` rather than run after it resolves.
   * Run afterwards, the dialog is gone before the request has even left, and a
   * refusal lands on a screen with nothing left to say — which is exactly how
   * posting came to look like a button that does nothing. Handed over, the
   * confirm button spins, the dialog closes only once the ledger has actually
   * moved, and a failure leaves it open on top of the interceptor's message so
   * there is somewhere to retry from.
   *
   * The ERP refuses a post with a 422 — `runNothingRecorded` on a sheet with no
   * lines, `runNotDraft`, `productionOrderNotRunnable`, a required reading left
   * blank — carrying a message already translated into `x-lang`. Surfacing it
   * is the interceptor's job now; this method only has to not swallow it.
   */
  private confirmed(
    keys: { titleKey: string; messageKey: string; toastKey: string },
    color: 'success' | 'warning' | 'error',
    icon: string,
    work: () => Observable<unknown>,
  ): void {
    void this.confirm
      .ask({
        titleKey: keys.titleKey,
        messageKey: keys.messageKey,
        color,
        action: () => work().pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        // False is a cancel OR a failure the dialog kept itself open for.
        // Neither has changed anything, so neither gets a success toast.
        if (!done) return;
        this.toaster.show({
          icon,
          message: this.transloco.translate(keys.toastKey),
          type: color,
        });
        this.store.revalidate();
      });
  }

  /** Material leaves the store and a reel comes into existence. */
  protected post(row: ProductionRunRow): void {
    this.confirmed(
      {
        titleKey: 'factory.productionRuns.postTitle',
        messageKey: 'factory.productionRuns.postMessage',
        toastKey: 'factory.productionRuns.posted',
      },
      'success',
      'check-mark',
      () => this.api.post(row._id),
    );
  }

  /** Reverses what it moved. The run stays, marked reversed. */
  protected reverse(row: ProductionRunRow): void {
    this.confirmed(
      {
        titleKey: 'factory.productionRuns.reverseTitle',
        messageKey: 'factory.productionRuns.reverseMessage',
        toastKey: 'factory.productionRuns.reversed',
      },
      'warning',
      'undo',
      () => this.api.reverse(row._id),
    );
  }

  protected remove(row: ProductionRunRow): void {
    this.confirmed(
      {
        titleKey: 'factory.productionRuns.deleteTitle',
        messageKey: 'factory.productionRuns.deleteMessage',
        toastKey: 'factory.productionRuns.deleted',
      },
      'error',
      'delete',
      () => this.api.remove(row._id),
    );
  }
}
