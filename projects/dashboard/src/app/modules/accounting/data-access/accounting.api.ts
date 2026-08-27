import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';
import { ListQuery, Paginated } from '@space-core-http';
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
  InsuranceClaimRow,
  InsuranceCompanyPayload,
  InsuranceCompanyRow,
  InvoiceRow,
  InvoiceSummary,
  PaymentPayload,
  PaymentRow,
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

  cancel(id: ObjectId, payload: CancelInvoicePayload = {}): Observable<InvoiceRow> {
    return this.api.patch<InvoiceRow>(`${this.path}/${id}/cancel`, payload);
  }
}

/** Payments (API guide section 6.2). Create only — payments are never edited. */
@Injectable({ providedIn: 'root' })
export class PaymentsApi extends LisResource<PaymentRow, PaymentPayload> {
  static readonly PATH = 'payments';
  readonly path = PaymentsApi.PATH;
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

/** Daily closing (API guide section 6.4). */
@Injectable({ providedIn: 'root' })
export class DailyClosingApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'daily-closing';

  list(query?: ListQuery): Observable<Paginated<DailyClosingRow>> {
    return this.api.list<DailyClosingRow>(DailyClosingApi.PATH, query);
  }

  /** The day's figures before it is closed. `date` is required. */
  summary(date: string, branchId?: ObjectId | null): Observable<DailyClosingSummary> {
    const branch = branchId ? `&branchId=${branchId}` : '';
    return this.api.get<DailyClosingSummary>(
      `${DailyClosingApi.PATH}/summary?date=${date}${branch}`,
    );
  }

  close(payload: CloseDayPayload = {}): Observable<DailyClosingRow> {
    return this.api.post<DailyClosingRow>(`${DailyClosingApi.PATH}/close`, payload);
  }
}
