import { Paginated } from '@space/core-http';
import { firstValueFrom, of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { InvoiceRow, PaymentRow } from '../../accounting/data-access/accounting.models';
import {
  chunk,
  fetchAllPages,
  hasNextPage,
  historyWindow,
  latest,
  livePayments,
  patientBilling,
  paymentDate,
  paymentsByMethod,
  percentOf,
  sumByBucket,
} from './patient-history';

/**
 * The patient page's arithmetic. Every rule here is invisible when broken — a
 * cancelled invoice quietly counted as owed, the last page of a long history
 * never read, a percentage a tenth off — so a spec is the only thing that
 * notices.
 */

const page = <T>(items: T[], current: number, total: number, per = 2): Paginated<T> => ({
  items,
  pagination: { mode: 'full', current, per, total, from: null, to: null, path: '' },
});

const invoice = (patch: Partial<InvoiceRow>): InvoiceRow => ({
  _id: 'i',
  status: 'issued',
  subtotal: 0,
  discountAmount: 0,
  insuranceCoverage: 0,
  patientShare: 0,
  total: 0,
  paidAmount: 0,
  remainingAmount: 0,
  ...patch,
});

describe('reading a whole list', () => {
  it('knows the last page from the total', () => {
    expect(hasNextPage(page([1, 2], 1, 3))).toBe(true);
    expect(hasNextPage(page([3], 2, 3))).toBe(false);
    expect(hasNextPage({ items: [1], pagination: null })).toBe(false);
    // An empty page never asks for another, whatever the total says.
    expect(hasNextPage(page([], 1, 10))).toBe(false);
  });

  it('reads page after page until the last, in order', async () => {
    const pages = [page(['a', 'b'], 1, 5), page(['c', 'd'], 2, 5), page(['e'], 3, 5)];
    const fetch = vi.fn((n: number) => of(pages[n - 1]));
    const list = await firstValueFrom(fetchAllPages(fetch));
    expect(fetch.mock.calls.map(([n]) => n)).toEqual([1, 2, 3]);
    expect(list).toEqual({ rows: ['a', 'b', 'c', 'd', 'e'], complete: true });
  });

  it('stops at the cap, and says the history is cut short', async () => {
    const fetch = vi.fn((n: number) => of(page([`r${n}`, `s${n}`], n, 100)));
    const list = await firstValueFrom(fetchAllPages(fetch, 2));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(list.rows).toEqual(['r1', 's1', 'r2', 's2']);
    expect(list.complete).toBe(false);
  });

  it('splits ids into runs under the server’s `[in]` cap', () => {
    expect(chunk(['a', 'b', 'c', 'd', 'e'], 2)).toEqual([['a', 'b'], ['c', 'd'], ['e']]);
    expect(chunk([], 2)).toEqual([]);
  });
});

describe('what the patient owes', () => {
  it('leaves a cancelled invoice out of every figure', () => {
    const billing = patientBilling([
      invoice({ total: 500, insuranceCoverage: 300, patientShare: 200, paidAmount: 200, remainingAmount: 0, status: 'paid' }),
      invoice({ total: 150, patientShare: 150, paidAmount: 50, remainingAmount: 100, status: 'partially_paid' }),
      // Its figures stay on the record after a cancel — it still owes nothing.
      invoice({ total: 900, patientShare: 900, remainingAmount: 900, status: 'cancelled' }),
    ]);
    expect(billing).toEqual({
      invoices: 2,
      cancelled: 1,
      total: 650,
      coverage: 300,
      patientShare: 350,
      paid: 250,
      outstanding: 100,
      unpaid: 1,
    });
    // The identity the headline tiles rest on.
    expect(billing.paid + billing.outstanding).toBe(billing.patientShare);
  });

  it('adds money to the cent', () => {
    const billing = patientBilling([
      invoice({ patientShare: 0.1, paidAmount: 0.1 }),
      invoice({ patientShare: 0.2, paidAmount: 0.2 }),
    ]);
    expect(billing.patientShare).toBe(0.3);
    expect(billing.paid).toBe(0.3);
  });

  it('splits payments by method', () => {
    const payment = (method: PaymentRow['method'], amount: number) => ({ _id: 'p', invoice: 'i', method, amount }) as PaymentRow;
    const byMethod = paymentsByMethod([payment('cash', 100), payment('card', 50.5), payment('cash', 20)]);
    expect(byMethod.get('cash')).toEqual({ amount: 120, count: 2 });
    expect(byMethod.get('card')).toEqual({ amount: 50.5, count: 1 });
    expect(byMethod.has('insurance')).toBe(false);
  });

  it('counts no cancelled payment — it was handed back, as the server counts it', () => {
    const payment = (method: PaymentRow['method'], amount: number, cancelledAt?: string) =>
      ({ _id: 'p', invoice: 'i', method, amount, cancelledAt }) as PaymentRow;
    const payments = [payment('cash', 100), payment('card', 50, '2026-09-30T11:00:00.000Z'), payment('cash', 20)];
    expect(livePayments(payments)).toHaveLength(2);
    const byMethod = paymentsByMethod(payments);
    expect(byMethod.get('cash')).toEqual({ amount: 120, count: 2 });
    expect(byMethod.has('card')).toBe(false);
  });

  it('dates a payment by when it was taken', () => {
    const base = { _id: 'p', invoice: 'i', method: 'cash', amount: 1 } as PaymentRow;
    expect(paymentDate({ ...base, collectedAt: '2026-01-02T10:00:00Z', createdAt: '2026-01-03T00:00:00Z' })).toBe('2026-01-02T10:00:00Z');
    expect(paymentDate({ ...base, createdAt: '2026-01-03T00:00:00Z' })).toBe('2026-01-03T00:00:00Z');
  });

  it('multiplies before dividing a percentage', () => {
    // 201 of 400 is exactly 50.25%: (201 / 400) * 1000 is 502.49999…, which
    // rounds down to 50.2; 201000 / 400 is 502.5 and rounds to 50.3.
    expect(percentOf(201, 400)).toBe('50.3%');
    expect(percentOf(11500, 20000)).toBe('57.5%');
    expect(percentOf(1, 3)).toBe('33.3%');
    expect(percentOf(5, 0)).toBe('—');
  });

  it('finds the newest date', () => {
    expect(latest(['2026-01-01T00:00:00Z', null, '2026-03-01T00:00:00Z', 'nonsense'])).toBe('2026-03-01T00:00:00Z');
    expect(latest([])).toBeNull();
  });
});

describe('the chart window', () => {
  const now = new Date(2026, 8, 15); // 15 September 2026

  it('draws at least six months, ending this month', () => {
    const window = historyWindow([new Date(2026, 8, 2).toISOString()], now);
    expect(window).toEqual({
      bucket: 'month',
      keys: ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'],
    });
  });

  it('draws every month back to the first record', () => {
    const window = historyWindow([new Date(2025, 9, 20).toISOString(), null], now);
    expect(window.bucket).toBe('month');
    expect(window.keys[0]).toBe('2025-10');
    expect(window.keys.at(-1)).toBe('2026-09');
    expect(window.keys).toHaveLength(12);
  });

  it('switches to years rather than cutting off a patient seen long ago', () => {
    const window = historyWindow([new Date(2022, 2, 1).toISOString()], now);
    expect(window).toEqual({ bucket: 'year', keys: ['2022', '2023', '2024', '2025', '2026'] });
  });

  it('sums each period, and drops what falls outside the window', () => {
    const window = { bucket: 'month' as const, keys: ['2026-08', '2026-09'] };
    const rows = [
      { at: new Date(2026, 7, 3).toISOString(), amount: 10.1 },
      { at: new Date(2026, 7, 30).toISOString(), amount: 0.2 },
      { at: new Date(2026, 8, 1).toISOString(), amount: 5 },
      { at: new Date(2026, 5, 1).toISOString(), amount: 99 },
      { at: null, amount: 7 },
    ];
    expect(sumByBucket(rows, window, (row) => row.at, (row) => row.amount)).toEqual([10.3, 5]);
  });
});
