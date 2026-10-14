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
import { DeliveryNotesApi } from '../data-access/sales.api';
import {
  canPostNote,
  canReverseNote,
  DeliveryNoteEnums,
  DeliveryNoteRow,
  linesTotalOf,
  noteIsEditable,
  noteTone,
  weighbridgeAgrees,
} from '../data-access/sales.models';
import { DeliveryNoteFormModal } from './delivery-note-form-modal';
import { MoneyPipe } from '../../../shared/money.pipe';

/**
 * The despatch log (`/sales/delivery-notes`) — every lorry that left.
 *
 * ## The weighbridge disagreement is a COLUMN
 *
 * `gross − tare` is the lorry; the lines' total is the reels. Two measurements
 * of one load, and the server refuses a gap beyond ten kilogrammes at posting.
 * Showing it in the list means a draft that will be refused is visible before
 * anybody presses Post.
 *
 * Where no weight was taken the column is blank rather than "agrees": a pallet
 * of sheets is counted, not weighed, and the server skips the check entirely.
 *
 * ## Post and Reverse are one permission, and it is not `update`
 *
 * Loading a lorry and committing the shipment are two acts. Both are gated on
 * `erp_delivery_notes:post`.
 *
 * ## `?orderId=` pre-selects the order
 *
 * The order screen links here with it, so "ship against this order" is one click
 * rather than a search in a picker.
 */
@Component({
  selector: 'app-delivery-notes-page',
  templateUrl: './delivery-notes-page.html',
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
    MoneyPipe,
  ],
  providers: [
    ...provideModal(),
    provideDataTable<DeliveryNoteRow>({
      fetch: (query) => inject(DeliveryNotesApi).list(query),
      headerKeys: [
        { key: 'code', labelKey: 'factory.common.fields.code', fixed: true },
        { key: 'partner', labelKey: 'factory.salesOrders.fields.customer' },
        { key: 'deliveryDate', labelKey: 'factory.deliveryNotes.fields.deliveryDate' },
        { key: 'salesOrder', labelKey: 'factory.salesOrders.title', hideable: true },
        { key: 'netWeight', labelKey: 'factory.deliveryNotes.fields.netWeight' },
        { key: 'linesTotal', labelKey: 'factory.deliveryNotes.fields.linesTotal' },
        { key: 'vehicleNo', labelKey: 'factory.deliveryNotes.fields.vehicleNo', hideable: true },
        { key: 'totalAmount', labelKey: 'factory.salesOrders.fields.totalAmount', hideable: true },
        { key: 'deliveryStatus', labelKey: 'factory.deliveryNotes.fields.deliveryStatus' },
        { key: 'actions', labelKey: 'common.actions', class: 'w-px' },
      ],
      limiter: true,
      search: { placeholder: 'factory.deliveryNotes.searchPlaceholder' },
      filter: {
        active: true,
        columns: ['deliveryStatus', 'partnerId', 'salesOrderId', 'deliveryDate'],
      },
      emptyState: {
        empty: {
          illustration: 'box',
          titleKey: 'factory.deliveryNotes.emptyTitle',
          descriptionKey: 'factory.deliveryNotes.emptyHint',
          actions: [
            {
              labelKey: 'factory.deliveryNotes.add',
              icon: 'plus',
              variant: 'primary',
              perm: PERM.deliveryNotesCreate,
              run: () => inject(ModalRouteService).openParam('note', 'new'),
            },
          ],
        },
        filtered: {
          titleKey: 'factory.deliveryNotes.noMatch',
          badgeKey: 'common.filtered',
          badgeTone: 'neutral',
        },
      },
    }),
  ],
})
export class DeliveryNotesPage {
  protected readonly PERM = PERM;
  protected readonly tone = noteTone;
  protected readonly quantity = formatQuantity;
  protected readonly isEditable = noteIsEditable;
  protected readonly canPost = canPostNote;
  protected readonly canReverse = canReverseNote;

  private readonly api = inject(DeliveryNotesApi);
  private readonly store = injectDataTable<DeliveryNoteRow>();
  private readonly modalService = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<DeliveryNoteEnums>({ statuses: [] });

  /**
   * Open one record's own page.
   *
   * The list opens a PAGE and the toolbar opens a MODAL: the note is raised when the load is picked, and the weighbridge and the customer's signature come later. A dialog
   * holding both jobs asked for answers nobody had yet.
   */
  protected openNote(row: DeliveryNoteRow): void {
    void this.router.navigate(['/sales/delivery-notes', row._id]);
  }

  protected readonly noteRoute = injectModalHost().bind({
    param: 'note',
    open: (value: unknown) => {
      // The order screen links here with `?orderId=`, so shipping against a
      // known order is one click rather than a search in a picker.
      const orderId = this.route.snapshot.queryParamMap.get('orderId') ?? undefined;

      const ref = this.modalService.open(
        DeliveryNoteFormModal,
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

  /** What the reels say the lorry is carrying. */
  protected linesTotal(row: DeliveryNoteRow): number {
    return linesTotalOf(row.lines);
  }

  /**
   * `null` where no weight was taken — the server skips the check there, so a
   * warning would be warning about the normal case.
   */
  protected weighbridgeOk(row: DeliveryNoteRow): boolean | null {
    return weighbridgeAgrees(Number(row.netWeight) || 0, this.linesTotal(row));
  }

  protected post(row: DeliveryNoteRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deliveryNotes.postTitle',
        messageKey: 'factory.deliveryNotes.postMessage',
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
          message: this.transloco.translate('factory.deliveryNotes.posted'),
          type: 'success',
        });
        this.store.revalidate();
      });
  }

  /** Refused by the server while a posted return stands against the note. */
  protected reverse(row: DeliveryNoteRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deliveryNotes.reverseTitle',
        messageKey: 'factory.deliveryNotes.reverseMessage',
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
          message: this.transloco.translate('factory.deliveryNotes.reversed'),
          type: 'warning',
        });
        this.store.revalidate();
      });
  }

  protected remove(row: DeliveryNoteRow): void {
    void this.confirm
      .ask({
        titleKey: 'factory.deliveryNotes.deleteTitle',
        messageKey: 'factory.deliveryNotes.deleteMessage',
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
          message: this.transloco.translate('factory.deliveryNotes.deleted'),
          type: 'error',
        });
        this.store.revalidate();
      });
  }
}
