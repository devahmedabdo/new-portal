import { HttpResponse } from '@angular/common/http';
import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery } from '@space/core-http';

import { ObjectId } from '../../../core/models/erp.models';
import { ErpResource } from '../../../core/services/erp-resource';
import { PaymentRow } from '../../receivables/data-access/receivables.models';
import {
  ExpenseCategoryPayload,
  ExpenseCategoryRow,
  ExpenseGroupBy,
  ExpenseOutstandingRow,
  ExpensePayload,
  ExpenseRow,
  ExpenseSummary,
} from './expenses.models';

/** `apps/erp/src/modules/expenses/expense-categories`. */
@Injectable({ providedIn: 'root' })
export class ExpenseCategoriesApi extends ErpResource<
  ExpenseCategoryRow,
  ExpenseCategoryPayload
> {
  static readonly PATH = 'expense-categories';
  readonly path = ExpenseCategoriesApi.PATH;
}

/*
 * A category needs no `…DeletedApi`: the shared restore screen keys on `name`
 * and a category has one. Only a record whose identity is a code and a
 * description — a voucher, a stock movement — has to supply a label, which is
 * what `ExpensesDeletedApi` below is for.
 */

/**
 * `apps/erp/src/modules/expenses/expenses`.
 *
 * `post` commits the voucher to the books and `cancel` undoes it with a
 * **reversing entry** — never a delete. Both rows stay in the ledger, because
 * an accounting record is what was reported and "this was wrong, here is the
 * correction" is the honest version of that.
 */
@Injectable({ providedIn: 'root' })
export class ExpensesApi extends ErpResource<ExpenseRow, ExpensePayload> {
  static readonly PATH = 'expenses';
  readonly path = ExpensesApi.PATH;

  /** Commits it (`erp_expenses:post`). A failed posting fails the whole call. */
  post(id: ObjectId): Observable<ExpenseRow> {
    return this.api.post<ExpenseRow>(`${this.path}/${id}/post`, {});
  }

  /** Reverses it. Refused while any payment stands against it. */
  cancel(id: ObjectId): Observable<ExpenseRow> {
    return this.api.post<ExpenseRow>(`${this.path}/${id}/cancel`, {});
  }

  /**
   * What is still owed — this module's OWN aging list.
   *
   * Deliberately separate from `/purchase-invoices/outstanding`: the two clear
   * through different accounts, and an unpaid expense sitting in accounts
   * payable would show in the AP balance and in no aging list at all.
   *
   * `on_credit` only, and it already excludes a voucher settled to the last
   * piastre. Do not filter it again client-side with a different threshold, or
   * the list and the report disagree and nobody can explain why.
   */
  outstanding(params: { partnerId?: ObjectId; asOf?: string } = {}) {
    const query = new URLSearchParams();
    if (params.partnerId) query.set('partnerId', String(params.partnerId));
    if (params.asOf) query.set('asOf', params.asOf);
    const suffix = query.toString() ? `?${query.toString()}` : '';
    return this.api.get<ExpenseOutstandingRow[]>(
      `${this.path}/outstanding${suffix}`,
    );
  }

  /**
   * What was spent over a window, sliced three ways.
   *
   * **Both dates are required** — the server refuses a half-open window, and
   * for a reason worth repeating on the screen: an unbounded `from` scans every
   * voucher the factory ever wrote, and a `to` defaulting to now gives a
   * different answer each time the same report is run.
   *
   * It reads the VOUCHERS, not the ledger, so it owns the breakdown while the
   * trial balance owns the total. A figure typed straight into a manual journal
   * entry against an expense account will not appear here.
   */
  summary(params: {
    from: string;
    to: string;
    groupBy: ExpenseGroupBy;
    categoryId?: ObjectId;
    departmentId?: ObjectId;
    partnerId?: ObjectId;
  }): Observable<ExpenseSummary> {
    const query = new URLSearchParams({
      from: params.from,
      to: params.to,
      groupBy: params.groupBy,
    });
    if (params.categoryId) query.set('categoryId', String(params.categoryId));
    if (params.departmentId) {
      query.set('departmentId', String(params.departmentId));
    }
    if (params.partnerId) query.set('partnerId', String(params.partnerId));
    return this.api.get<ExpenseSummary>(
      `${this.path}/summary?${query.toString()}`,
    );
  }

  /** The posted payments settling one voucher — its detail panel lists them. */
  payments(id: ObjectId): Observable<PaymentRow[]> {
    return this.api.get<PaymentRow[]>(`${this.path}/${id}/payments`);
  }

  /**
   * Attaches a scan of the bill.
   *
   * Allowed on a POSTED voucher — the paper arrives after the expense is
   * recorded, and an attachment is evidence about the document rather than part
   * of it. Only a cancelled voucher refuses.
   *
   * No explicit `Content-Type`: the browser has to set the multipart boundary
   * itself, and naming the type here would strip it.
   */
  uploadAttachment(id: ObjectId, file: File): Observable<ExpenseRow> {
    const body = new FormData();
    body.append('file', file);
    return this.api.post<ExpenseRow>(`${this.path}/${id}/attachments`, body);
  }

  /**
   * The bytes of one scan.
   *
   * Served as an attachment and never inline, so a screen that wants to SHOW
   * the bill renders this blob in an `img` tag — where nothing can execute —
   * rather than pointing an iframe at the endpoint.
   */
  downloadAttachment(
    id: ObjectId,
    attachmentId: ObjectId,
  ): Observable<HttpResponse<Blob>> {
    return this.api.download(`${this.path}/${id}/attachments/${attachmentId}`);
  }

  /** Removes one scan, keeping the voucher and every figure on it. */
  deleteAttachment(id: ObjectId, attachmentId: ObjectId): Observable<ExpenseRow> {
    return this.api.delete<ExpenseRow>(
      `${this.path}/${id}/attachments/${attachmentId}`,
    );
  }
}

/**
 * Soft-deleted vouchers.
 *
 * The shared restore screen requires a `name` on every row and an expense has
 * none — its identity is a code and a payee — so one is supplied here and the
 * return type widened with it.
 */
@Injectable({ providedIn: 'root' })
export class ExpensesDeletedApi extends ExpensesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          // The payee is what somebody restoring a mis-keyed voucher would
          // recognise it by; the bill number and then the code are fallbacks.
          name:
            row.partner?.name ||
            row.payeeName ||
            row.documentNo ||
            row.code,
        })),
      })),
    );
  }
}
