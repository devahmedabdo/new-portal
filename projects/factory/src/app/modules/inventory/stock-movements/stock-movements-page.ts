import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { LocalizedPipe } from '@space/core-translate';
import { DatePipe } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { tap } from 'rxjs';
import { Router, RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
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
import { StockMovementsApi } from '../data-access/stock.api';
import {
  canReverse,
  isDraft,
  movementTone,
  StockMovementEnums,
  StockMovementRow,
} from '../data-access/stock.models';
import { StockMovementFormModal } from './stock-movement-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * The stock register (`/inventory/stock-movements`) — every movement of every
 * quantity in the factory.
 *
 * ## Two things this screen must not do
 *
 * **1. It must not filter its display to `posted`.** A reversed movement and its
 * reversal are equal and opposite, and they net to zero only if BOTH are shown.
 * Hiding the original would render the reversal alone and make the register
 * appear to report negative stock — which is exactly the bug that shipped in the
 * accounting aggregations. The default filter is therefore "everything live",
 * and `reversed` is a visible state with its own badge tone, not a hidden one.
 *
 * **2. It must not show Post or Reverse without `stockMovementsPost`.** That is a
 * separate grant from `create` on purpose — keying a truck ticket at the
 * weighbridge and committing it to the ledger are routinely two people — so a
 * storekeeper who can create would otherwise see a primary action that 403s.
 *
 * ## Row actions depend on the lifecycle, not on permissions alone
 *
 * A draft is editable and deletable; a posted movement is immutable and offers
 * Reverse instead; a reversed one offers nothing. `isDraft` and `canReverse` are
 * shared with the modal so the two cannot disagree about which is which.
 */
@Component({
  selector: 'app-stock-movements-page',
  templateUrl: './stock-movements-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LocalizedPipe,
    DatePipe,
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
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<StockMovementRow>({
      fetch: (query) => inject(StockMovementsApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'date', labelKey: 'factory.common.fields.date' },
        { key: 'movementType', labelKey: 'factory.stockMovements.fields.type' },
        { key: 'description', labelKey: 'factory.common.fields.description' },
        { key: 'reference', labelKey: 'factory.stockMovements.fields.reference', hideable: true },
        { key: 'lines', labelKey: 'factory.stockMovements.fields.lineCount', hideable: true },
        { key: 'totalValue', labelKey: 'factory.stockMovements.fields.totalValue' },
        { key: 'movementStatus', labelKey: 'factory.stockMovements.fields.movementStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      // Server-side across `code`, `description` and `reference` — so a truck
      // ticket number finds its movement.
      search: { placeholder: 'factory.stockMovements.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['movementType', 'movementStatus', 'source', 'date'],
      },

      // No default sort here: the server repository already orders stock
      // movements newest-first, and a second declaration of the same intent is
      // one more place for the two to disagree.

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.stockMovements.emptyTitle',
          descriptionKey: 'factory.stockMovements.emptyHint',
          actions: [
            {
              labelKey: 'factory.stockMovements.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.stockMovementsCreate,
              run: () => inject(ModalRouteService).openParam('movement', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.stockMovements.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class StockMovementsPage {
  protected readonly PERM = PERM;
  protected readonly isDraft = isDraft;
  protected readonly canReverse = canReverse;
  protected readonly tone = movementTone;

  private readonly api = inject(StockMovementsApi);
  private readonly store = injectDataTable<StockMovementRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /** Fetched so the type and status filters cannot drift from the server. */
  protected readonly enums = signal<StockMovementEnums>({
    types: [],
    statuses: [],
    directions: [],
    sources: [],
  });

  /**
   * Open one movement's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL, and the split is the
   * point: the commonest movement in a mill is one line — this reel into that
   * hall — which is a short dialog, while a multi-line transfer and every posted
   * document need a grid with real width and the posting actions beside it. The
   * old modal did both jobs and a third (rendering a posted movement read-only)
   * inside a dialog with nowhere to scroll.
   */
  protected openMovement(row: StockMovementRow): void {
    void this.router.navigate(['/inventory/stock-movements', row._id]);
  }

  /** `?movement=new` only — the create modal. Everything else is the page above. */
  protected readonly movementRoute = injectModalHost().bind({
    param: 'movement',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        StockMovementFormModal,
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

  /**
   * Commits the movement to the ledger.
   *
   * Confirmed, because it is the point of no return: after this the movement is
   * immutable and the only way back is a reversal, which leaves both rows in the
   * register forever.
   *
   * Every interesting server error surfaces here rather than on save — the draft
   * is re-validated at posting, so a reel consumed since it was keyed fails now.
   * The toast carries the server's own translated message, which for an unmapped
   * account names the slot.
   */
  protected post(row: StockMovementRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.postTitle',
        messageKey: 'factory.stockMovements.postMessage',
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
          message: this.transloco.translate('factory.stockMovements.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /**
   * Undoes a posted movement with an equal and opposite one.
   *
   * Both rows stay in the register — the confirmation says so, because a user
   * who expects a delete will otherwise report the original as a bug.
   */
  protected reverse(row: StockMovementRow): void {
    let reversal: StockMovementRow | null = null;

    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.reverseTitle',
        messageKey: 'factory.stockMovements.reverseMessage',
        color: 'warning',
        // The toast names the reversing movement's own code, and `ask` resolves
        // only whether it worked — so the row is caught on the way past.
        action: () =>
          this.api.reverse(row._id).pipe(
            tap((created) => (reversal = created)),
            takeUntilDestroyed(this.destroyRef),
          ),
      })
      .then((done) => {
        if (!done || !reversal) return;
        this.toaster.show({
          icon: 'undo',
          message: this.transloco.translate('factory.stockMovements.reversed', {
            code: reversal.code,
          }),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  /** Drafts only. A posted movement refuses DELETE server-side as well. */
  protected remove(row: StockMovementRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.stockMovements.deleteTitle',
        messageKey: 'factory.stockMovements.deleteMessage',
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
          message: this.transloco.translate('factory.stockMovements.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
