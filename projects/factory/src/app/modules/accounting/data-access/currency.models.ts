import { ObjectId } from '../../../core/models/erp.models';

/**
 * What kind of rate a row is.
 *
 * A day has several true answers for "what is a dollar worth" and in Egypt they
 * differ by a wide margin: the central bank's published rate, what a bank will
 * actually sell at, and the parallel market. The type is stored, it is part of
 * the row's uniqueness key, and the screen shows it beside the number — "51.11
 * official" and "53.40 bank sell" are both facts about the same morning.
 */
export type ExchangeRateSourceType =
  | 'official'
  | 'market'
  | 'bank_buy'
  | 'bank_sell'
  | 'manual';

/** Which integration produced the row. `manual` means a person typed it. */
export type ExchangeRateProvider = 'manual' | 'frankfurter';

/** A currency the factory transacts in. */
export interface CurrencyRow {
  _id: ObjectId;
  /** ISO 4217, upper-case. The identity — it is not editable. */
  code: string;
  name: string;
  nameAr: string;
  symbol?: string;
  /**
   * The functional currency of the books. Exactly one row carries it, and it is
   * moved by `PATCH /currencies/:id/set-base`, never by an ordinary edit.
   */
  isBaseCurrency: boolean;
  isActive: boolean;
  /** How many decimals an amount in this currency carries. 2 for most, 0 for JPY. */
  decimals: number;
  notes?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface CurrencyPayload {
  code?: string;
  name?: string;
  nameAr?: string;
  symbol?: string;
  isActive?: boolean;
  decimals?: number;
  notes?: string;
}

/** One currency's price in another, on one date, from one authority. */
export interface ExchangeRateRow {
  _id: ObjectId;
  baseCurrency: string;
  quoteCurrency: string;
  /**
   * How many of `quoteCurrency` one `baseCurrency` buys.
   *
   * The direction is fixed: `base = foreign × rate`. Never divide by it —
   * inverting turns a 51,000-pound invoice into one worth 19.55, and the
   * arithmetic still looks like arithmetic.
   */
  rate: number;
  /** The day it is for, at UTC midnight. */
  date: string;
  /** The authority: `CBE`, a bank's name, `MANUAL`. */
  source: string;
  sourceType: ExchangeRateSourceType;
  provider: ExchangeRateProvider;
  /**
   * True when an integration produced it — and what makes it **immutable**.
   * The server refuses to edit or delete an automatic row, because it is a
   * record of what an authority published. The cure is a manual row for the
   * same day, which is visibly somebody's own number.
   */
  isAutomatic: boolean;
  notes?: string;
  status?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface ManualRatePayload {
  baseCurrency: string;
  quoteCurrency?: string;
  rate: number;
  /** `YYYY-MM-DD`. */
  date: string;
  sourceType?: ExchangeRateSourceType;
  source?: string;
  notes?: string;
}

export interface UpdateRatePayload {
  rate?: number;
  notes?: string;
}

export interface SyncRatePayload {
  baseCurrency: string;
  quoteCurrency?: string;
  /** Frankfurter's provider key. `CBE` for the Central Bank of Egypt. */
  provider?: string;
  /** `YYYY-MM-DD` for a historical fetch. */
  date?: string;
}

/** Why a fetch produced no rate. The cures differ, so the screen distinguishes them. */
export type SyncFailure = 'unreachable' | 'timeout' | 'rejected' | 'malformed';

/**
 * What a sync returns.
 *
 * **`ok: false` arrives with HTTP 200, not an error status.** A provider that
 * cannot be reached is the expected case in an offline product, not a server
 * fault — so this is a result to render, not an exception to catch. Read `ok`
 * before anything else.
 */
export interface SyncResult {
  ok: boolean;
  /** False when the row already existed. Syncing twice is harmless and does not overwrite. */
  created: boolean;
  rate?: ExchangeRateRow;
  failure?: SyncFailure;
  /** Operator-facing detail for a log. Not the message to show the user. */
  detail?: string;
}

/** What a full `sync-all` cycle did. */
export interface SyncAllResult {
  synced: number;
  created: number;
  failed: number;
}

/**
 * The rate a transaction must use, with its provenance.
 *
 * `identity` is true when the document is already in the base currency: the
 * rate is exactly 1 and no lookup happened. That is what keeps ordinary
 * single-currency documents working with no rate table at all — so a form
 * showing an exchange-rate field must hide it when this is true.
 */
export interface ResolvedRate {
  rate: number;
  baseCurrency: string;
  quoteCurrency: string;
  date: string;
  source: string;
  sourceType: ExchangeRateSourceType;
  identity: boolean;
}

export interface ExchangeRateEnums {
  sourceTypes: ExchangeRateSourceType[];
  providers: ExchangeRateProvider[];
}

/**
 * The currency state a transaction form carries.
 *
 * All four are stored on the document, and that is the point: storing only
 * `baseAmount` loses what the customer was actually invoiced, and storing only
 * the foreign amount makes every report depend on today's rate. Once posted,
 * `exchangeRate` and `baseAmount` are history and must never be recomputed.
 */
export interface MoneyInCurrency {
  currencyCode: string;
  foreignAmount: number;
  exchangeRate: number;
  baseAmount: number;
}

/**
 * `base = foreign × rate`, rounded to the base currency's decimals.
 *
 * Mirrors `ErpExchangeRatesService.toBaseAmount` exactly. Two copies of one
 * rounding rule will eventually disagree by a piastre and make a screen
 * contradict the document it just saved — so if the server's changes, change
 * this with it.
 */
export function toBaseAmount(
  foreignAmount: number,
  rate: number,
  decimals = 2,
): number {
  const factor = 10 ** decimals;
  return Math.round(Number(foreignAmount) * Number(rate) * factor) / factor;
}
