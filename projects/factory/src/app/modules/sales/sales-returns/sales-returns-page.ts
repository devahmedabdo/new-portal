import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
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
import { SalesReturnsApi } from '../data-access/sales.api';
import {
  canPostReturn,
  canReverseReturn,
  dispositionTone,
  linesTotalOf,
  returnIsEditable,
  returnTone,
  SalesReturnEnums,
  SalesReturnRow,
} from '../data-access/sales.models';
import { SalesReturnFormModal } from './sales-return-form-modal';

/**
 * What came back (`/sales/returns`).
 *
 * ## The REASON leads, not the code
 *
 * This screen is read to find out what is going wrong. A list ordered by
 * document number answers a question nobody is asking; the reason and the
 * disposition are what a quality manager opens it for.
 *
 * ## `scrap` is coloured as a loss, because it is one
 *
 * It posts two movements — the paper in, then written off — so the stock on hand
 * is unchanged and the waste account carries the value. `restock` and `repulp`
 * put the material back to work.
 *
 * ## Post and Reverse are one permission, and it is not `update`
 *
 * Recording a customer's complaint and accepting the stock back are two acts.
 * Both are gated on `erp_sales_returns:post`.
 */
@Component({
  selector: 'app-sales-returns-page',
  templateUrl: './sales-returns-page.html',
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
  ],
  providers: [
    ...provideModal(),
    provideDataTable<SalesReturnRow>({
      fetch: (query) => inject(SalesReturnsApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'returnDate', labelKey: 'factory.salesReturns.fields.returnDate' },
        { key: 'partner', labelKey: 'factory.salesOrders.fields.customer' },
        { key: 'reason', labelKey: 'factory.salesReturns.fields.reason' },
        { key: 'disposition', labelKey: 'factory.salesReturns.fields.disposition' },
        { key: 'quantity', labelKey: 'factory.salesReturns.fields.quantity' },
        {
          key: 'deliveryNote',
          labelKey: 'factory.deliveryNotes.title',
          hideable: true,
        },
        { key: 'returnStatus', labelKey: 'factory.salesReturns.fields.returnStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.salesReturns.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['returnStatus', 'disposition', 'partnerId', 'returnDate'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.salesReturns.emptyTitle',
          descriptionKey: 'factory.salesReturns.emptyHint',
          actions: [
            {
              labelKey: 'factory.salesReturns.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.salesReturnsCreate,
              run: () => inject(ModalRouteService).openParam('return', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.salesReturns.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class SalesReturnsPage {
  protected readonly PERM = PERM;
  protected readonly tone = returnTone;
  protected readonly dispositionTone = dispositionTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = returnIsEditable;
  protected readonly canPost = canPostReturn;
  protected readonly canReverse = canReverseReturn;

  private readonly api = inject(SalesReturnsApi);
  private readonly store = injectDataTable<SalesReturnRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<SalesReturnEnums>({
    statuses: [],
    dispositions: [],
  });

  /**
   * Open one record's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL: a return is booked at the gate with a reason, and what to do with the goods is decided once somebody has looked at them. A dialog
   * holding both jobs asked for answers nobody had yet.
   */
  protected openReturn(row: SalesReturnRow): void {
    void this.router.navigate(['/sales/sales-returns', row._id]);
  }

  protected readonly returnRoute = injectModalHost().bind({
    param: 'return',
    open: (value: unknown) => {
      // The despatch screen links here with `?noteId=`, so recording a return
      // off a known shipment is one click rather than a search in a picker.
      const noteId = this.route.snapshot.queryParamMap.get('noteId') ?? undefined;

      const ref = this.modalService.open(
        SalesReturnFormModal,
        { data: { value, noteId } },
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

  protected total(row: SalesReturnRow): number {
    return linesTotalOf(row.lines);
  }

  /** A scrap return wrote it off as well as taking it back. */
  protected wasWrittenOff(row: SalesReturnRow): boolean {
    return Boolean(row.wasteMovementId);
  }

  protected post(row: SalesReturnRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesReturns.postTitle',
        messageKey:
          row.disposition === 'scrap'
            ? 'factory.salesReturns.postScrapMessage'
            : 'factory.salesReturns.postMessage',
        color: row.disposition === 'scrap' ? 'error' : 'success',
        action: () =>
          this.api
            .post(row._id)
            .pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        if (!done) return;
        this.toaster.show({
          icon: 'check-mark',
          message: this.transloco.translate('factory.salesReturns.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  protected reverse(row: SalesReturnRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesReturns.reverseTitle',
        messageKey: 'factory.salesReturns.reverseMessage',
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
          message: this.transloco.translate('factory.salesReturns.reversed'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: SalesReturnRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.salesReturns.deleteTitle',
        messageKey: 'factory.salesReturns.deleteMessage',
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
          message: this.transloco.translate('factory.salesReturns.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
