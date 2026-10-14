import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../../core/models/lis.models';
import { LisResource } from '../../../../core/services/lis-resource';
import { ExpenseRow } from '../../data-access/accounting.models';
import {
  BillPaymentPayload,
  BillPaymentResult,
  OutstandingBills,
  SupplierBillPayload,
  SupplierBillRow,
} from './supplier-bills.models';

/**
 * Supplier bills. `deleted()` needs no label supplied: the shared deleted
 * screen is not used here — the bills have a page of their own.
 */
@Injectable({ providedIn: 'root' })
export class SupplierBillsApi extends LisResource<SupplierBillRow, SupplierBillPayload> {
  static readonly PATH = 'supplier-bills';
  readonly path = SupplierBillsApi.PATH;

  /** The bill's live payments — the expenses paying it — newest first. */
  payments(id: ObjectId): Observable<ExpenseRow[]> {
    return this.api.get<ExpenseRow[]>(`${this.path}/${id}/payments`);
  }

  /** Pays (part of) the bill — records an expense linked to it. */
  pay(id: ObjectId, payload: BillPaymentPayload): Observable<BillPaymentResult> {
    return this.api.post<BillPaymentResult>(`${this.path}/${id}/payments`, payload);
  }

  /** Every supplier still owed, largest first, with the grand totals. */
  outstanding(filter: { supplier?: ObjectId; branch?: ObjectId } = {}): Observable<OutstandingBills> {
    const params = new URLSearchParams();
    if (filter.supplier) params.set('supplier', filter.supplier);
    if (filter.branch) params.set('branch', filter.branch);
    const query = params.toString();
    return this.api.get<OutstandingBills>(`${this.path}/outstanding${query ? `?${query}` : ''}`);
  }
}
