import { DestroyRef, Injectable, Type, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, switchMap } from 'rxjs/operators';

import { ObjectId } from '../../core/models/erp.models';
import { PrintService } from '../../core/print/print.service';
import { CompanyProfileStore } from '../../modules/settings/data-access/company-profile.store';
import { ExpensesApi } from '../../modules/expenses/data-access/expenses.api';
import {
  PaymentsApi,
  PurchaseInvoicesApi,
  SalesInvoicesApi,
} from '../../modules/receivables/data-access/receivables.api';
import { TransfersApi } from '../../modules/treasury/data-access/treasury.api';
import {
  GoodsReceiptsApi,
  PurchaseOrdersApi,
} from '../../modules/purchasing/data-access/purchasing.api';
import { DeliveryNotesApi, SalesOrdersApi } from '../../modules/sales/data-access/sales.api';
import { MaintenanceOrdersApi } from '../../modules/maintenance/data-access/maintenance.api';

import { DeliveryNotePrint } from './documents/delivery-note-print';
import { ExpensePrint } from './documents/expense-print';
import { GoodsReceiptPrint } from './documents/goods-receipt-print';
import { MaintenanceOrderPrint } from './documents/maintenance-order-print';
import { PaymentPrint } from './documents/payment-print';
import { PurchaseInvoicePrint } from './documents/purchase-invoice-print';
import { PurchaseOrderPrint } from './documents/purchase-order-print';
import { SalesInvoicePrint } from './documents/sales-invoice-print';
import { SalesOrderPrint } from './documents/sales-order-print';
import { TransferPrint } from './documents/transfer-print';

/**
 * Every printable document in one place.
 *
 * ## No page injects `PrintService` directly
 *
 * A screen asks for "print this invoice"; it does not decide which component
 * renders it, what the file is called, or what has to be loaded first. That
 * knowledge lives here, once, so eight screens cannot each get a piece of it
 * slightly wrong.
 *
 * ## Everything is resolved BEFORE the job starts
 *
 * This is the rule the whole file is shaped around. `printComponent` renders,
 * calls `appRef.tick()`, and hits `window.print()` on the next animation frame
 * — **synchronously**. A fetch begun inside a document would still be in flight
 * when the print dialog opened, and the paper would carry a blank letterhead
 * and empty lines. So every method here:
 *
 *   1. loads the company profile (once per session) **and** the full record,
 *   2. waits for both,
 *   3. *then* prints.
 *
 * ## The record is re-fetched even when the caller has a row
 *
 * A list row is what the list endpoint projects; the detail endpoint is what
 * carries `lines[].item`, the full partner and — on a receipt — the codes of
 * the invoices it settled. Printing from the row in hand would produce a
 * document with blank descriptions, which is the exact failure this feature
 * exists to fix.
 *
 * ## Titles are CODES, not translated names
 *
 * The document title becomes the file name when somebody chooses "Save as PDF".
 * `SINV-00042.pdf` is a file a person can find again; `فاتورة مبيعات.pdf` is
 * the same file eleven times in one folder.
 */
@Injectable({ providedIn: 'root' })
export class PrintingService {
  private readonly printer = inject(PrintService);
  private readonly company = inject(CompanyProfileStore);
  private readonly destroyRef = inject(DestroyRef);

  private readonly salesInvoices = inject(SalesInvoicesApi);
  private readonly purchaseInvoices = inject(PurchaseInvoicesApi);
  private readonly payments = inject(PaymentsApi);
  private readonly expenses = inject(ExpensesApi);
  private readonly transfers = inject(TransfersApi);
  private readonly purchaseOrders = inject(PurchaseOrdersApi);
  private readonly goodsReceipts = inject(GoodsReceiptsApi);
  private readonly deliveryNotes = inject(DeliveryNotesApi);
  private readonly salesOrders = inject(SalesOrdersApi);
  private readonly maintenanceOrders = inject(MaintenanceOrdersApi);

  printSalesInvoice(id: ObjectId): void {
    this.run(this.salesInvoices.get(id), SalesInvoicePrint, 'invoice');
  }

  printPurchaseInvoice(id: ObjectId): void {
    this.run(this.purchaseInvoices.get(id), PurchaseInvoicePrint, 'invoice');
  }

  printPayment(id: ObjectId): void {
    this.run(this.payments.get(id), PaymentPrint, 'payment');
  }

  printExpense(id: ObjectId): void {
    this.run(this.expenses.get(id), ExpensePrint, 'expense');
  }

  printTransfer(id: ObjectId): void {
    this.run(this.transfers.get(id), TransferPrint, 'transfer');
  }

  printPurchaseOrder(id: ObjectId): void {
    this.run(this.purchaseOrders.get(id), PurchaseOrderPrint, 'order');
  }

  printGoodsReceipt(id: ObjectId): void {
    this.run(this.goodsReceipts.get(id), GoodsReceiptPrint, 'receipt');
  }

  printDeliveryNote(id: ObjectId): void {
    this.run(this.deliveryNotes.get(id), DeliveryNotePrint, 'note');
  }

  printSalesOrder(id: ObjectId): void {
    this.run(this.salesOrders.get(id), SalesOrderPrint, 'order');
  }

  printMaintenanceOrder(id: ObjectId): void {
    this.run(this.maintenanceOrders.get(id), MaintenanceOrderPrint, 'order');
  }

  /**
   * A REPORT, printed from rows the screen already has.
   *
   * The eight above fetch one record by id; a report has no id, and re-fetching
   * would print something other than what was on screen — a different sort
   * order, or a period somebody had since changed. So the rows come in.
   *
   * What it still shares with them, and the reason it belongs here rather than
   * in the page: `ensureLoaded()`. A page that called
   * `PrintService.printComponent` directly would print before the company
   * profile had resolved, and the letterhead would come out blank — which is
   * exactly what happened when this was a bare template.
   */
  printReport<C>(
    component: Type<C>,
    inputs: Record<string, unknown>,
    title: string,
  ): void {
    this.company
      .ensureLoaded()
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe(() => {
        // Unlike a document, a report with no letterhead is still worth
        // printing: the figures are the point, and `ensureLoaded` never throws.
        this.printer.printComponent(component, {
          inputs: inputs as never,
          title,
        });
      });
  }

  /**
   * The shape all eight share: load both, then print.
   *
   * `forkJoin` and not a `switchMap` chain — the profile and the record do not
   * depend on each other, and a serial pair would double the wait before the
   * dialog opens on a button somebody expects to be instant.
   *
   * `inputs: { doc }` for every document, so the eight components take one
   * required input under one name and this method stays generic.
   */
  private run<T extends { _id: ObjectId; code?: string }>(
    fetch: Observable<T>,
    component: Type<unknown>,
    fallbackName: string,
  ): void {
    forkJoin({
      // `ensureLoaded` never throws — a missing letterhead prints a document
      // without one rather than failing a print somebody needs.
      company: this.company.ensureLoaded(),
      doc: fetch,
    })
      .pipe(
        catchError(() => of(null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((result) => {
        // The record itself failing IS a reason not to print: paper with the
        // right letterhead and no content is worse than no paper.
        if (!result?.doc) return;
        this.printer.printComponent(component, {
          inputs: { doc: result.doc } as never,
          title: result.doc.code || fallbackName,
        });
      });
  }
}
