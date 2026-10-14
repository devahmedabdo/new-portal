import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import {
  ConfirmService,
  injectModalHost,
  ModalService,
  provideModal,
} from '@space/ui-modal';
import {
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
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { TransfersApi } from '../data-access/treasury.api';
import {
  amountLeaving,
  transferIsEditable,
  TransferRow,
} from '../data-access/treasury.models';
import { TreasuryTransferFormModal } from './treasury-transfer-form-modal';

/**
 * Treasury transfers (`/treasury/transfers`).
 *
 * ## The list opens a PAGE; the toolbar opens a MODAL
 *
 * Keying a transfer is four fields — from, to, how much, when — and belongs in
 * a dialog somebody fills in thirty seconds while holding the cheque book.
 * *Reading* one is a different job: what left against what arrived, the charge,
 * whether it reached the books, and which document reversed which. That is the
 * details page, and it is where *Post* and *Reverse* live.
 *
 * ## A REVERSED row still counts, so it is never filtered away
 *
 * The default view shows every status. A screen that quietly filtered to
 * `posted` would render a reversal without its original and appear to report
 * money arriving from nowhere — the same rule the journal and the stock ledger
 * already impose. The status filter is offered; it is not applied for anybody.
 *
 * ## Two amounts, because there are two amounts
 *
 * `amount` is what ARRIVED; `amount + feeAmount` is what LEFT. Showing one
 * figure for both ends is wrong at one of them, and it is the source end that a
 * bank statement will disagree with — so the charge has its own column and the
 * leaving figure is available beside it.
 */
@Component({
  selector: 'app-treasury-transfers-page',
  templateUrl: './treasury-transfers-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    DatePipe,
    DecimalPipe,
    TranslocoDirective,
    Toolbar,
    DataTable,
    FilterMenu,
    FilterField,
    FilterColumn,
    Select,
    Option,
    DateRangeFilter,
    Btn,
    TooltipDirective,
    HasPermDirective,
    StatusBadge,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<TransferRow>({
      fetch: (query) => inject(TransfersApi).list(query),

      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        {
          key: 'transferDate',
          labelKey: 'factory.treasuryTransfers.fields.transferDate',
        },
        { key: 'route', labelKey: 'factory.treasuryTransfers.fields.route' },
        {
          key: 'amount',
          labelKey: 'factory.treasuryTransfers.fields.arrived',
        },
        {
          key: 'feeAmount',
          labelKey: 'factory.treasuryTransfers.fields.fee',
          hideable: true,
        },
        {
          key: 'leaving',
          labelKey: 'factory.treasuryTransfers.fields.left',
          hideable: true,
        },
        {
          key: 'transferStatus',
          labelKey: 'factory.treasuryTransfers.fields.transferStatus',
        },
        {
          key: 'instrumentNo',
          labelKey: 'factory.treasuryTransfers.fields.instrumentNo',
          hideable: true,
        },
        { key: 'status', labelKey: 'common.status', hideable: true },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],

      limiter: true,
      search: { placeholder: 'factory.treasuryTransfers.searchPlaceholder' },
      /*
       * `transferStatus`, never `status` — that one is the soft-delete column,
       * and a filter name the repository does not allow is DROPPED silently,
       * returning every row as though nothing were set.
       */
      filter: {
        active: true,
        columns: [
          'transferStatus',
          'fromTreasuryAccountId',
          'toTreasuryAccountId',
          'transferDate',
        ],
      },

      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.treasuryTransfers.emptyTitle',
          descriptionKey: 'factory.treasuryTransfers.emptyHint',
          actions: [
            {
              labelKey: 'factory.treasuryTransfers.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.treasuryTransfersCreate,
              run: () => undefined,
            },
          ],
        },
        filtered: {
          titleKey: 'factory.treasuryTransfers.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class TreasuryTransfersPage {
  protected readonly PERM = PERM;
  protected readonly leaving = amountLeaving;
  protected readonly editable = transferIsEditable;

  private readonly api = inject(TransfersApi);
  private readonly store = injectDataTable<TransferRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Deep-linkable CREATE modal: `?transfer=new`.
   *
   * Create only. Editing one means reading it first — what it cost, whether it
   * posted, what it reversed — and that is the details page.
   */
  protected readonly transferRoute = injectModalHost().bind({
    param: 'transfer',
    open: (value: unknown) => {
      const ref = this.modalService.open(
        TreasuryTransferFormModal,
        { data: { value } },
        'top',
      );
      ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
        if (saved) this.store.revalidate();
      });
      return ref;
    },
  });

  protected openNew(): void {
    this.transferRoute.open('new');
  }

  /** The row opens the document, not a dialog. */
  protected openRow(row: TransferRow): void {
    void this.router.navigate(['/treasury/transfers', row._id]);
  }

  /** Drafts only — a posted transfer is corrected by a reversal. */
  protected remove(row: TransferRow, event: Event): void {
    event.stopPropagation();
    void this.confirm
      .ask({
        titleKey: 'factory.treasuryTransfers.deleteTitle',
        messageKey: 'factory.treasuryTransfers.deleteMessage',
        color: 'error',
        action: () =>
          this.api.remove(row._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.treasuryTransfers.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
