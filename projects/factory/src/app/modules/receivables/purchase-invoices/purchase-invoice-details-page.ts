import { DatePipe, DecimalPipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ConfirmService } from '@space/ui-modal';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Kpi,
  Loading,
  ToastService,
  TooltipDirective,
} from '@space/ui';
import { switchMap } from 'rxjs';

import { ObjectId } from '../../../core/models/erp.models';
import { PERM } from '../../../core/permissions/perm-keys';
import { PrintingService } from '../../../shared/print/printing.service';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ViewField } from '../../../shared/view-field/view-field';
import { PurchaseInvoicesApi } from '../data-access/receivables.api';
import {
  PurchaseInvoiceRow,
  invoiceIsEditable,
  isSettled,
  remainingOf,
} from '../data-access/receivables.models';
import { LiveDocumentBanner, liveDocument } from '../../../shared/live-document/live-document';

const num = (value: unknown): number => Number(value ?? 0) || 0;

/**
 * One supplier invoice, whole (`/receivables/purchase-invoices/:id`).
 *
 * ## Why a page, when the modal already edits one
 *
 * The modal is for *entering* an invoice; this is for *answering questions about
 * one*. Those are different jobs and they were collapsed into a list row that
 * could show neither: which deliveries it bills for, what it booked, and what
 * has been paid against it. A clerk fielding a supplier's call needs all three
 * at once, and none of them fit in a table cell.
 *
 * ## Three links this screen exists to make walkable
 *
 * - **The goods receipts** it bills. Naming them is what lets the server refuse
 *   an invoice claiming more than was accepted — and an invoice that names none
 *   was never checked against anything, which is worth SAYING rather than
 *   leaving as an empty section.
 * - **The journal entry** it raised. `Dr goods received not invoiced / Cr
 *   accounts payable`, and the one place to see that the document and the books
 *   agree.
 * - **The payments** allocated to it. `paidAmount` is recomputed from them, so a
 *   figure that looks wrong is answered by the list beneath it rather than by a
 *   support call.
 *
 * ## Nothing here is editable
 *
 * A draft is edited in the modal; a posted invoice is a liability the server
 * refuses to PATCH. So this page carries ACTIONS — post, cancel, print, edit —
 * and renders every value as a record. A disabled input would read as a field
 * waiting for something, which on a posted invoice is a lie the screen keeps
 * telling.
 *
 * ## The side panels load independently, and a failure is not fatal
 *
 * The receipts, the entry and the payments are three separate requests. Any of
 * them can fail — a permission the user lacks, most likely — and the invoice
 * itself is still worth showing. So each has its own signal and its own empty
 * state, and none of them can take the page down.
 */
@Component({
  selector: 'app-purchase-invoice-details-page',
  templateUrl: './purchase-invoice-details-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    LiveDocumentBanner,
    LocalizedPipe,
    DatePipe,
    DecimalPipe,
    TranslocoDirective,
    HasPermDirective,
    Card,
    Kpi,
    Badge,
    Btn,
    Alert,
    Loading,
    TooltipDirective,
    StatusBadge,
    ViewField,
  ],
})
export class PurchaseInvoiceDetailsPage {
  protected readonly PERM = PERM;

  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(PurchaseInvoicesApi);
  private readonly printing = inject(PrintingService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly row = signal<PurchaseInvoiceRow | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  /** One flag for every action, so two cannot be fired at once. */
  protected readonly busy = signal(false);

  /*
   * Read off the invoice, not fetched.
   *
   * `GET /purchase-invoices/:id` attaches all three, so the page that used to
   * cost `3 + n` requests — the invoice, one per goods receipt, the entry, and
   * the whole payments list filtered client-side — now costs ONE.
   *
   * Optional on the row because a LIST row carries none of them; `?? []` is
   * what keeps this page honest if it is ever handed one.
   */
  protected readonly receipts = computed(() => this.row()?.goodsReceipts ?? []);
  protected readonly entry = computed(() => this.row()?.journalEntry ?? null);
  protected readonly payments = computed(() => this.row()?.payments ?? []);

  /**
   * The lines, derived once per load.
   *
   * A method per column would run on every change-detection pass, for every
   * line, whatever caused the pass — and this page has four figures per row.
   */
  protected readonly lineVms = computed(() =>
    (this.row()?.lines ?? []).map((line, index) => ({
      index,
      itemId: String(line.itemId),
      item: (line as unknown as { item?: { name?: string; code?: string } }).item,
      quantity: num(line.quantity),
      unitPrice: num(line.unitPrice),
      // What the supplier charged, before the base-currency conversion.
      foreignUnitPrice: line.foreignUnitPrice ?? null,
      lineTotal: num(line.lineTotal ?? num(line.quantity) * num(line.unitPrice)),
      notes: line.notes ?? '',
    })),
  );

  protected readonly remaining = computed(() => {
    const invoice = this.row();
    return invoice ? remainingOf(invoice) : 0;
  });

  protected readonly settled = computed(() => {
    const invoice = this.row();
    return !!invoice && isSettled(invoice);
  });

  /** Only a draft may be edited, posted, or deleted. */
  protected readonly editable = computed(() => invoiceIsEditable(this.row()));
  protected readonly canPost = computed(
    () => this.editable() && (this.row()?.lines?.length ?? 0) > 0,
  );
  protected readonly canCancel = computed(
    () => this.row()?.invoiceStatus === 'posted' && num(this.row()?.paidAmount) <= 0.009,
  );

  /**
   * An invoice that names no goods receipt was checked against nothing.
   *
   * Not an error — a freight charge has no delivery to match — but the one fact
   * about this document that is invisible unless the screen says it.
   */
  protected readonly unverified = computed(
    () => (this.row()?.goodsReceiptIds ?? []).length === 0,
  );

  /** What the payments add up to, from the rows themselves. */
  protected readonly allocatedTotal = computed(
    () =>
      Math.round(
        this.payments().reduce(
          (sum, payment) =>
            sum +
            (payment.allocations ?? [])
              .filter(
                (a) => String(a.purchaseInvoiceId ?? '') === String(this.row()?._id ?? ''),
              )
              .reduce((t, a) => t + num(a.amount), 0),
          0,
        ) * 100,
      ) / 100,
  );

  /**
   * Keeps this page current while somebody else works on the same document —
   * see `liveDocument`. Unsaved edits are never overwritten; the banner asks.
   */
  protected readonly live = liveDocument({
    type: 'erp_purchase_invoices',
    reload: () => this.reload(),
  });

  constructor() {
    this.route.paramMap
      .pipe(
        switchMap((params) => {
          this.loading.set(true);
          this.failed.set(false);
          return this.api.get(params.get('id') as ObjectId);
        }),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe({
        next: (row) => {
          this.row.set(row);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }


  private reload(): void {
    const invoice = this.row();
    if (!invoice) return;
    this.api
      .get(invoice._id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((row) => {
        this.row.set(row);
      });
  }

  protected openReceipt(id: ObjectId): void {
    void this.router.navigate(['/purchasing/goods-receipts', id]);
  }

  protected openEntry(id: ObjectId): void {
    void this.router.navigate(['/accounting/journal-entries', id]);
  }

  protected back(): void {
    void this.router.navigate(['/receivables/purchase-invoices']);
  }

  protected edit(): void {
    const invoice = this.row();
    if (!invoice || !this.editable()) return;
    void this.router.navigate(['/receivables/purchase-invoices'], {
      queryParams: { invoice: invoice._id },
    });
  }

  protected print(): void {
    const invoice = this.row();
    if (invoice) this.printing.printPurchaseInvoice(invoice._id);
  }

  /** Commits it: `Dr goods received not invoiced / Cr accounts payable`. */
  protected post(): void {
    const invoice = this.row();
    if (!invoice) return;
    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.postTitle',
        messageKey: 'factory.purchaseInvoices.postMessage',
        color: 'primary',
        action: () => this.api.post(invoice._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'check',
          message: this.transloco.translate('factory.purchaseInvoices.posted'),
          type: 'success',
        });
        this.reload();
      });
  }

  /**
   * Reverses its entry. Both rows stay in the books — an accounting record is
   * what was reported, and "this was wrong, here is the correction" is the
   * honest version of that.
   */
  protected cancel(): void {
    const invoice = this.row();
    if (!invoice) return;
    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.cancelTitle',
        messageKey: 'factory.purchaseInvoices.cancelMessage',
        color: 'warning',
        action: () => this.api.cancel(invoice._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'reload',
          message: this.transloco.translate('factory.purchaseInvoices.cancelled'),
          type: 'warning',
        });
        this.reload();
      });
  }

  protected remove(): void {
    const invoice = this.row();
    if (!invoice) return;
    this.busy.set(true);
    void this.confirm
      .ask({
        titleKey: 'factory.purchaseInvoices.deleteTitle',
        messageKey: 'factory.purchaseInvoices.deleteMessage',
        color: 'error',
        action: () => this.api.remove(invoice._id).pipe(takeUntilDestroyed(this.destroyRef)),
      })
      .then((done) => {
        this.busy.set(false);
        if (!done) return;
        this.toaster.show({
          icon: 'delete',
          message: this.transloco.translate('factory.purchaseInvoices.deleted'),
          type: 'error',
        });
        this.back();
      });
  }
}
