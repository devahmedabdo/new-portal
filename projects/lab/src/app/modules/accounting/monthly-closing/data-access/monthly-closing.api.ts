import { Injectable, inject } from '@angular/core';
import { Observable } from 'rxjs';

import { ObjectId } from '../../../../core/models/lis.models';
import { ApiService } from '../../../../core/services/api.service';
import { ExpenseRow } from '../../data-access/accounting.models';
import {
  CommissionLine,
  CommissionParty,
  MonthlyClosingMonth,
  PayCommissionPayload,
} from './monthly-closing.models';

/** The monthly closing: one month's money and commissions, closing it, and paying the commissions. */
@Injectable({ providedIn: 'root' })
export class MonthlyClosingApi {
  private readonly api = inject(ApiService);

  static readonly PATH = 'monthly-closing';

  /** The month — its closing once closed, worked out live until then. Paid is always live. */
  month(month: string, tz: string): Observable<MonthlyClosingMonth> {
    return this.api.get<MonthlyClosingMonth>(
      `${MonthlyClosingApi.PATH}?month=${month}&tz=${encodeURIComponent(tz)}`,
    );
  }

  /** Closes a month that has ended. Not undone. */
  close(month: string, tz: string): Observable<MonthlyClosingMonth> {
    return this.api.post<MonthlyClosingMonth>(`${MonthlyClosingApi.PATH}/close`, { month, tz });
  }

  /** The live expenses paying the month's commissions, newest first. */
  payments(month: string, filter: { doctor?: ObjectId; party?: CommissionParty } = {}): Observable<ExpenseRow[]> {
    const params = new URLSearchParams({ month });
    if (filter.doctor) params.set('doctor', filter.doctor);
    if (filter.party) params.set('party', filter.party);
    return this.api.get<ExpenseRow[]>(`${MonthlyClosingApi.PATH}/payments?${params.toString()}`);
  }

  /** Pays (part of) a doctor's or an assistant's commission — records an expense. */
  pay(payload: PayCommissionPayload): Observable<{ payment: ExpenseRow; line: CommissionLine; month: MonthlyClosingMonth }> {
    return this.api.post(`${MonthlyClosingApi.PATH}/payments`, payload);
  }
}
