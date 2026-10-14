import { Injectable } from '@angular/core';
import { map, Observable } from 'rxjs';
import { ListQuery } from '@space/core-http';

import { ObjectId } from '../../../core/models/erp.models';
import { ErpResource } from '../../../core/services/erp-resource';
import {
  CurrencyPayload,
  CurrencyRow,
  ExchangeRateEnums,
  ExchangeRateRow,
  ExchangeRateSourceType,
  ManualRatePayload,
  ResolvedRate,
  SyncAllResult,
  SyncRatePayload,
  SyncResult,
  UpdateRatePayload,
} from './currency.models';

/** `apps/erp/src/modules/accounting/currencies`. */
@Injectable({ providedIn: 'root' })
export class CurrenciesApi extends ErpResource<CurrencyRow, CurrencyPayload> {
  static readonly PATH = 'currencies';
  readonly path = CurrenciesApi.PATH;

  /**
   * Every active currency, unpaginated.
   *
   * What a transaction form's picker reads — there are a handful of them, so a
   * search box and a 50-row cap would be friction for nothing. It carries
   * `decimals` and `isBaseCurrency`, which the form needs before it can decide
   * whether to show an exchange-rate field at all.
   */
  active(): Observable<CurrencyRow[]> {
    return this.api.get<CurrencyRow[]>(`${this.path}/active`);
  }

  /**
   * The functional currency of the books.
   *
   * Every transaction screen needs it before it can render, because it decides
   * which currency means "rate of 1". Errors when the installation has none —
   * there is deliberately no default, since assuming one would denominate a set
   * of books in a currency nobody chose.
   */
  base(): Observable<CurrencyRow> {
    return this.api.get<CurrencyRow>(`${this.path}/base`);
  }

  /**
   * Moves the base currency (`erp_currencies:update`).
   *
   * **Its own call, and not a field on `update()`** — the API refuses it there.
   * Every posted figure in the journal is denominated in whatever the base was
   * when it was posted, so flipping it does not re-denominate history; it
   * silently redefines what every past number meant, and a trial balance still
   * balances afterwards. Confirm before calling this.
   */
  setBase(id: ObjectId): Observable<CurrencyRow> {
    return this.api.patch<CurrencyRow>(`${this.path}/${id}/set-base`, {});
  }
}

/**
 * Soft-deleted currencies, for the shared restore screen.
 *
 * The screen renders a `name` per row, so the code is folded in: two currencies
 * side by side read as "Egyptian Pound" and "US Dollar" without their codes,
 * which is exactly the column somebody scans to find the row they deleted.
 */
@Injectable({ providedIn: 'root' })
export class CurrenciesDeletedApi extends CurrenciesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => ({
          ...row,
          name: `${(row as CurrencyRow).code} — ${(row as CurrencyRow).nameAr}`,
        })),
      })),
    );
  }
}

/** `apps/erp/src/modules/accounting/exchange-rates`. */
@Injectable({ providedIn: 'root' })
export class ExchangeRatesApi extends ErpResource<
  ExchangeRateRow,
  ManualRatePayload
> {
  static readonly PATH = 'exchange-rates';
  readonly path = ExchangeRatesApi.PATH;

  /** The `sourceType` and `provider` vocabularies. Never hardcode them. */
  enums(): Observable<ExchangeRateEnums> {
    return this.api.get<ExchangeRateEnums>(`${this.path}/enums`);
  }

  /**
   * The newest stored rate for a pair, or `null`. **Never touches the network.**
   *
   * `null` is an ordinary answer, not an error: a pair nobody has quoted yet is
   * an empty field with a sync button beside it.
   */
  latest(base: string, quote?: string): Observable<ExchangeRateRow | null> {
    const params = new URLSearchParams({ base });
    if (quote) params.set('quote', quote);
    return this.api.get<ExchangeRateRow | null>(
      `${this.path}/latest?${params.toString()}`,
    );
  }

  /**
   * The rate a document dated `on` must use, with its provenance.
   *
   * This is what a transaction form calls when somebody picks a currency, and
   * it is deliberately the **same method the server uses when posting** — so
   * the rate on the screen and the rate the server resolves cannot disagree.
   *
   * It **errors** when nothing is stored, and that error is the whole offline
   * story: catch it and offer "sync from CBE" or "enter manually" rather than
   * leaving the form silently empty or defaulting to 1.
   */
  forTransaction(
    currency: string,
    on?: string,
    quote?: string,
  ): Observable<ResolvedRate> {
    const params = new URLSearchParams({ currency });
    if (on) params.set('on', on);
    if (quote) params.set('quote', quote);
    return this.api.get<ResolvedRate>(
      `${this.path}/for-transaction?${params.toString()}`,
    );
  }

  /** Every rate for a pair over a window, oldest first — what a chart plots. */
  history(params: {
    base: string;
    quote?: string;
    from?: string;
    to?: string;
    sourceType?: ExchangeRateSourceType;
    limit?: number;
  }): Observable<ExchangeRateRow[]> {
    const query = new URLSearchParams({ base: params.base });
    if (params.quote) query.set('quote', params.quote);
    if (params.from) query.set('from', params.from);
    if (params.to) query.set('to', params.to);
    if (params.sourceType) query.set('sourceType', params.sourceType);
    if (params.limit) query.set('limit', String(params.limit));
    return this.api.get<ExchangeRateRow[]>(
      `${this.path}/history?${query.toString()}`,
    );
  }

  /**
   * Fetches one pair from the provider (`erp_exchange_rates:sync`).
   *
   * **A failure arrives as HTTP 200 with `ok: false`, not an error status.** A
   * provider that cannot be reached is expected in an offline product, not a
   * server fault — so check `result.ok` rather than relying on the error
   * channel, and turn `ok: false` into "could not reach the provider; enter it
   * manually". Only a *bad request* — an unknown currency — errors.
   *
   * Pressing it twice on one afternoon is harmless: the second call returns the
   * stored row with `created: false` rather than overwriting, because a provider
   * correction must not change a number a posted document already used.
   */
  sync(payload: SyncRatePayload): Observable<SyncResult> {
    return this.api.post<SyncResult>(`${this.path}/sync`, payload);
  }

  /** Runs a full cycle over every pair the factory has ever quoted. */
  syncAll(): Observable<SyncAllResult> {
    return this.api.post<SyncAllResult>(`${this.path}/sync-all`, {});
  }

  /** A rate typed by a person (`erp_exchange_rates:create`). */
  createManual(payload: ManualRatePayload): Observable<ExchangeRateRow> {
    return this.api.post<ExchangeRateRow>(`${this.path}/manual`, payload);
  }

  /**
   * Corrects a hand-entered rate.
   *
   * The server **refuses an automatic row** — it is a record of what an
   * authority published, and editing it makes the installation disagree with
   * the bank while still naming the bank. Hide the action when
   * `row.isAutomatic`, and offer "add a manual rate for this day" instead.
   */
  override update(
    id: ObjectId,
    payload: UpdateRatePayload,
  ): Observable<ExchangeRateRow> {
    return this.api.patch<ExchangeRateRow>(`${this.path}/${id}`, payload);
  }
}

/**
 * Soft-deleted rates, for the shared restore screen.
 *
 * A rate has no name of its own, and its `code` is empty — so the row is named
 * by what actually identifies it: the pair, the date and the source. Without
 * this, every deleted rate renders as a blank line.
 */
@Injectable({ providedIn: 'root' })
export class ExchangeRatesDeletedApi extends ExchangeRatesApi {
  override deleted(query?: ListQuery) {
    return super.deleted(query).pipe(
      map((page) => ({
        ...page,
        items: page.items.map((row) => {
          const rate = row as ExchangeRateRow;
          const day = String(rate.date ?? '').slice(0, 10);
          return {
            ...row,
            name: `${rate.baseCurrency}/${rate.quoteCurrency} · ${rate.rate} · ${day} · ${rate.source}`,
          };
        }),
      })),
    );
  }
}
