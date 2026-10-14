import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';
import { LisResource } from '../../../core/services/lis-resource';
import { ApiService } from '../../../core/services/api.service';
import { ObjectId } from '../../../core/models/lis.models';
import {
  CancelInvoicePayload,
  ClaimStatusPayload,
  CloseDayPayload,
  DailyClosingRow,
  DailyClosingSummary,
  DiscountPayload,
  ExpenseCategoryPayload,
  ExpenseCategoryRow,
  ExpenseGrouping,
  ExpensePayload,
  ExpenseRow,
  ExpenseSummary,
  InsuranceClaimRow,
  InsuranceCompanyPayload,
  InsuranceCompanyRow,
  InvoiceRow,
  InvoiceSummary,
  PaymentPayload,
  PaymentRow,
  TaxCodePayload,
  TaxCodeRow,
  TaxSettings,
} from './accounting.models';

/**
 * Invoices (API guide section 6.1). Read plus two state changes — invoices
 * are issued by the visit transaction, never created directly.
 */
@Injectable({ providedIn: 'root' })
export class InvoicesApi extends LisResource<InvoiceRow> {
  static readonly PATH = 'invoices';
  readonly path = InvoicesApi.PATH;

  /** The cashier's totals block for one invoice. */
  summary(id: ObjectId): Observable<InvoiceSummary> {
    return this.api.get<InvoiceSummary>(`${this.path}/${id}/summary`);
  }

  applyDiscount(id: ObjectId, payload: DiscountPayload): Observable<InvoiceRow> {
    return this.api.patch<InvoiceRow>(`${this.path}/${id}/discount`, payload);
  }

  /**
   * The figures `applyDiscount` WOULD leave, written nowhere (6.6). With tax on,
   * a discount lowers the value each line is taxed on — so a screen showing
   * what is owed after a discount asks, rather than subtracting.
   */
  previewDiscount(id: ObjectId, payload: DiscountPayload): Observable<InvoiceSummary> {
    return this.api.post<InvoiceSummary>(`${this.path}/${id}/discount/preview`, payload);
  }

  cancel(id: ObjectId, payload: CancelInvoicePayload = {}): Observable<InvoiceRow> {
    return this.api.patch<InvoiceRow>(`${this.path}/${id}/cancel`, payload);
  }
}

/** Payments (API guide section 6.2). Taken and cancelled — never edited. */
@Injectable({ providedIn: 'root' })
export class PaymentsApi extends LisResource<PaymentRow, PaymentPayload> {
  static readonly PATH = 'payments';
  readonly path = PaymentsApi.PATH;

  /**
   * Cancels a payment. It stays on record, marked cancelled, and the invoice
   * is recounted from the payments still standing — so it owes this amount
   * again. Refused for one already cancelled, or one taken on a closed day.
   */
  cancel(id: ObjectId, reason?: string): Observable<PaymentRow> {
    return this.api.patch<PaymentRow>(`${this.path}/${id}/cancel`, reason ? { reason } : {});
  }
}

/**
 * Insurance companies (API guide section 6.3). Coverage is applied at visit
 * creation, so editing a company only affects visits created afterwards.
 */
@Injectable({ providedIn: 'root' })
export class InsuranceCompaniesApi extends LisResource<
  InsuranceCompanyRow,
  InsuranceCompanyPayload
> {
  static readonly PATH = 'insurance-companies';
  readonly path = InsuranceCompaniesApi.PATH;
}

/** Insurance claims — read plus a status transition. */
@Injectable({ providedIn: 'root' })
export class InsuranceClaimsApi extends LisResource<InsuranceClaimRow> {
  static readonly PATH = 'insurance-claims';
  readonly path = InsuranceClaimsApi.PATH;

  setStatus(id: ObjectId, payload: ClaimStatusPayload): Observable<InsuranceClaimRow> {
    return this.api.patch<InsuranceClaimRow>(`${this.path}/${id}/status`, payload);
  }
}

/**
 * Tax codes and the lab's tax settings (API guide section 6.6). Changing
 * either never touches an issued invoice: each keeps the mode it was issued in
 * and each line the code and rate it was billed at.
 */
@Injectable({ providedIn: 'root' })
export class TaxCodesApi extends LisResource<TaxCodeRow, TaxCodePayload> {
  static readonly PATH = 'tax-codes';
  readonly path = TaxCodesApi.PATH;

  settings(): Observable<TaxSettings> {
    return this.api.get<TaxSettings>(`${this.path}/settings`);
  }

  /**
   * Partial. The first time `enabled` goes on, the server seeds VAT14 and
   * EXEMPT. `defaultTaxCode: ''` clears the default — a null is dropped by the
   * API as "not sent".
   */
  updateSettings(payload: Partial<Omit<TaxSettings, 'defaultTaxCode'>> & { defaultTaxCode?: ObjectId | '' }): Observable<TaxSettings> {
    return this.api.patch<TaxSettings>(`${this.path}/settings`, payload);
  }
}

/** Daily closing (API guide section 6.4). */
@Injectable({ providedIn: 'root' })
export class DailyClosingApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'daily-closing';

  list(query?: ListQuery): Observable<Paginated<DailyClosingRow>> {
    return this.api.list<DailyClosingRow>(DailyClosingApi.PATH, query);
  }

  /**
   * One day's figures: its closing record once closed, the live figures with
   * `status: 'open'` until then. `date` is required.
   */
  summary(date: string, branchId?: ObjectId | null): Observable<DailyClosingSummary> {
    const branch = branchId ? `&branchId=${branchId}` : '';
    return this.api.get<DailyClosingSummary>(
      `${DailyClosingApi.PATH}/summary?date=${date}${branch}`,
    );
  }

  /** Closes TODAY — the server takes no date. */
  close(payload: CloseDayPayload = {}): Observable<DailyClosingRow> {
    return this.api.post<DailyClosingRow>(`${DailyClosingApi.PATH}/close`, payload);
  }
}

/** Expense categories (API guide section 6.5). */
@Injectable({ providedIn: 'root' })
export class ExpenseCategoriesApi extends LisResource<
  ExpenseCategoryRow,
  ExpenseCategoryPayload
> {
  static readonly PATH = 'expense-categories';
  readonly path = ExpenseCategoriesApi.PATH;
}

/**
 * Expenses (API guide section 6.5). One dated on a closed day is read-only —
 * the server refuses every change to it at `expenseDate`.
 */
@Injectable({ providedIn: 'root' })
export class ExpensesApi extends LisResource<ExpenseRow, ExpensePayload> {
  static readonly PATH = 'expenses';
  readonly path = ExpensesApi.PATH;

  /** Totals between two whole days (`yyyy-MM-dd`), largest group first. */
  summary(
    from: string,
    to: string,
    groupBy: ExpenseGrouping = 'category',
    branchId?: ObjectId | null,
  ): Observable<ExpenseSummary> {
    const branch = branchId ? `&branchId=${branchId}` : '';
    return this.api.get<ExpenseSummary>(
      `${this.path}/summary?from=${from}&to=${to}&groupBy=${groupBy}${branch}`,
    );
  }
}
