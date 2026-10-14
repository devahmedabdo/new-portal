import { Paginated } from '@space/core-http';
import { EMPTY, Observable, expand, reduce } from 'rxjs';

import { PaymentMethod, VisitStatus } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { InvoiceRow, PaymentRow, isPaymentCancelled } from '../../accounting/data-access/accounting.models';
import { VisitRow } from '../../visits/data-access/visits.models';

/**
 * One patient's whole history — every visit, invoice and payment — as the
 * patient page reads it.
 *
 * The server has no per-patient aggregate, so the page lists all three and
 * works the figures out here: the headline totals, the charts, and the tabs,
 * which render from the same rows rather than asking again. A patient's
 * history is small (tens of visits for someone monitored for years), and the
 * lists are paged through at the server's maximum page size to get it.
 *
 * Everything below is pure, so each rule is pinned by a spec.
 */

/** The server's cap on `limit`. */
export const HISTORY_PAGE_SIZE = 100;

/**
 * How many pages of one list the page reads before it stops — 2,000 rows. A
 * history cut short says so (`complete: false`) rather than passing a partial
 * total off as the whole.
 */
export const HISTORY_MAX_PAGES = 20;

/**
 * The server slices an `[in]` list to 200 ids without saying so, so payments
 * are asked for in chunks of invoice ids comfortably under it.
 */
export const INVOICE_ID_CHUNK = 100;

/** A list read to the end, or as far as `HISTORY_MAX_PAGES` allows. */
export interface HistoryList<T> {
  rows: T[];
  /** False when the list ran past the page cap and `rows` holds the newest only. */
  complete: boolean;
}

/**
 * Null where the viewer lacks the permission to read that list — the page
 * then leaves out the figures, the charts and the tab built on it.
 */
export interface PatientHistory {
  visits: VisitRow[] | null;
  invoices: InvoiceRow[] | null;
  payments: PaymentRow[] | null;
  complete: boolean;
}

/** Whether a page of a list has another after it. */
export function hasNextPage(page: Paginated<unknown>): boolean {
  const pagination = page.pagination;
  if (!pagination || !page.items.length) return false;
  if (pagination.mode === 'simple') return pagination.hasMore;
  return pagination.current * pagination.per < pagination.total;
}

/**
 * Every row of a list, one page after another. `fetchPage` is called with
 * 1, 2, 3… until a page says it is the last, or the cap is reached.
 */
export function fetchAllPages<T>(
  fetchPage: (page: number) => Observable<Paginated<T>>,
  maxPages = HISTORY_MAX_PAGES,
): Observable<HistoryList<T>> {
  return fetchPage(1).pipe(
    // `index` is the page just read, counted from 0 — so the next is index + 2.
    expand((page, index) => (index + 1 < maxPages && hasNextPage(page) ? fetchPage(index + 2) : EMPTY)),
    reduce<Paginated<T>, HistoryList<T>>(
      (list, page) => ({ rows: [...list.rows, ...page.items], complete: !hasNextPage(page) }),
      { rows: [], complete: true },
    ),
  );
}

/** `ids` in runs of at most `size`, order kept. */
export function chunk<T>(ids: readonly T[], size: number): T[][] {
  const runs: T[][] = [];
  for (let i = 0; i < ids.length; i += size) runs.push(ids.slice(i, i + size));
  return runs;
}

// ----- when -------------------------------------------------------------------

function parse(value: string | null | undefined): Date | null {
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** When a payment was taken: its `collectedAt`, else when it was recorded. */
export function paymentDate(payment: PaymentRow): string | null {
  return payment.collectedAt ?? payment.createdAt ?? null;
}

/** The newest of some dates, or null when none can be read. */
export function latest(values: readonly (string | null | undefined)[]): string | null {
  let best: { value: string; time: number } | null = null;
  for (const value of values) {
    const time = parse(value)?.getTime();
    if (time !== undefined && (!best || time > best.time)) best = { value: value!, time };
  }
  return best?.value ?? null;
}

// ----- the chart window -------------------------------------------------------

export type HistoryBucket = 'month' | 'year';

/** The periods a chart draws, oldest first: `yyyy-MM` for months, `yyyy` for years. */
export interface HistoryWindow {
  bucket: HistoryBucket;
  keys: string[];
}

const pad = (value: number) => String(value).padStart(2, '0');

/** The period a date falls in, in the viewer's own calendar. */
export function bucketKey(date: Date, bucket: HistoryBucket): string {
  return bucket === 'year' ? String(date.getFullYear()) : `${date.getFullYear()}-${pad(date.getMonth() + 1)}`;
}

/**
 * The periods to draw a patient's history over: every month from the first
 * record to this one, at least `minMonths` of them so a single visit is not
 * one column filling the chart — and years instead, from the first record's to
 * this one, once the months would be more than `maxMonths`. Cutting to the
 * last two years instead would draw a patient last seen three years ago as an
 * empty chart.
 */
export function historyWindow(
  dates: readonly (string | null | undefined)[],
  now: Date = new Date(),
  minMonths = 6,
  maxMonths = 24,
): HistoryWindow {
  let first = now;
  for (const value of dates) {
    const date = parse(value);
    if (date && date < first) first = date;
  }

  const spanned = (now.getFullYear() - first.getFullYear()) * 12 + (now.getMonth() - first.getMonth()) + 1;
  if (spanned > maxMonths) {
    const from = first.getFullYear();
    return {
      bucket: 'year',
      keys: Array.from({ length: now.getFullYear() - from + 1 }, (_, i) => String(from + i)),
    };
  }

  const count = Math.max(minMonths, spanned);
  return {
    bucket: 'month',
    keys: Array.from({ length: count }, (_, i) =>
      bucketKey(new Date(now.getFullYear(), now.getMonth() - (count - 1 - i), 1), 'month'),
    ),
  };
}

/** Money to the cent: sums of two-decimal amounts drift in binary floating point. */
const cents = (value: number) => Math.round(value * 100) / 100;

/**
 * `value` summed per period of the window. A row whose date falls outside it
 * — or cannot be read — is not counted.
 */
export function sumByBucket<T>(
  rows: readonly T[],
  window: HistoryWindow,
  date: (row: T) => string | null | undefined,
  value: (row: T) => number,
): number[] {
  const index = new Map(window.keys.map((key, i) => [key, i]));
  const sums = window.keys.map(() => 0);
  for (const row of rows) {
    const when = parse(date(row));
    const at = when ? index.get(bucketKey(when, window.bucket)) : undefined;
    if (at !== undefined) sums[at] += value(row) || 0;
  }
  return sums.map(cents);
}

// ----- the figures ------------------------------------------------------------

/**
 * What a patient has been billed, and where it stands. `patientShare` is the
 * patient's part (the total less the insurer's), and `paid + outstanding`
 * always comes to it.
 *
 * A CANCELLED invoice counts in none of it. The cancel only changes the
 * status — its figures stay on the record — and the server refuses to cancel
 * one that has taken money, so it is a bill nobody owes.
 */
export interface PatientBilling {
  /** Invoices that still count — every one but the cancelled. */
  invoices: number;
  cancelled: number;
  total: number;
  coverage: number;
  patientShare: number;
  paid: number;
  outstanding: number;
  /** Invoices with something still owed on them. */
  unpaid: number;
}

export function patientBilling(invoices: readonly InvoiceRow[]): PatientBilling {
  const billing: PatientBilling = {
    invoices: 0,
    cancelled: 0,
    total: 0,
    coverage: 0,
    patientShare: 0,
    paid: 0,
    outstanding: 0,
    unpaid: 0,
  };
  for (const invoice of invoices) {
    if (invoice.status === 'cancelled') {
      billing.cancelled++;
      continue;
    }
    billing.invoices++;
    billing.total += invoice.total || 0;
    billing.coverage += invoice.insuranceCoverage || 0;
    billing.patientShare += invoice.patientShare || 0;
    billing.paid += invoice.paidAmount || 0;
    billing.outstanding += invoice.remainingAmount || 0;
    if ((invoice.remainingAmount || 0) > 0) billing.unpaid++;
  }
  billing.total = cents(billing.total);
  billing.coverage = cents(billing.coverage);
  billing.patientShare = cents(billing.patientShare);
  billing.paid = cents(billing.paid);
  billing.outstanding = cents(billing.outstanding);
  return billing;
}

/** Invoices that still count toward what the patient owes. */
export function liveInvoices(invoices: readonly InvoiceRow[]): InvoiceRow[] {
  return invoices.filter((invoice) => invoice.status !== 'cancelled');
}

/**
 * Payments that still count — never a cancelled one, which is kept on record
 * but was handed back (or never taken), exactly as the server counts them.
 */
export function livePayments(payments: readonly PaymentRow[]): PaymentRow[] {
  return payments.filter((payment) => !isPaymentCancelled(payment));
}

/** How much was taken by each method, and in how many payments. Cancelled ones are not. */
export function paymentsByMethod(
  payments: readonly PaymentRow[],
): Map<PaymentMethod, { amount: number; count: number }> {
  const byMethod = new Map<PaymentMethod, { amount: number; count: number }>();
  for (const payment of livePayments(payments)) {
    const line = byMethod.get(payment.method) ?? { amount: 0, count: 0 };
    line.amount = cents(line.amount + (payment.amount || 0));
    line.count++;
    byMethod.set(payment.method, line);
  }
  return byMethod;
}

/** How many of the patient's visits stand at each status. */
export function visitsByStatus(visits: readonly VisitRow[]): Map<VisitStatus, number> {
  const byStatus = new Map<VisitStatus, number>();
  for (const visit of visits) byStatus.set(visit.status, (byStatus.get(visit.status) ?? 0) + 1);
  return byStatus;
}

/**
 * `part` of `whole` as a percentage to one decimal, `57.5%`. Multiplied before
 * dividing: `(part / whole) * 1000` rounds exact halves the wrong way, because
 * the quotient is already off in binary floating point.
 */
export function percentOf(part: number, whole: number): string {
  if (!whole) return '—';
  return `${Math.round((part * 1000) / whole) / 10}%`;
}

/** Invoice id → its code, for payments, which carry only the id. */
export function invoiceCodes(invoices: readonly InvoiceRow[]): Map<ObjectId, string> {
  return new Map(invoices.map((invoice) => [invoice._id, invoice.code ?? invoice._id]));
}
