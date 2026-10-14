import { Injectable, inject } from '@angular/core';
import { Observable, map } from 'rxjs';
import { ListQuery, Paginated } from '@space/core-http';

import { ObjectId } from '../../../core/models/erp.models';
import { ApiService } from '../../../core/services/api.service';
import { ErpResource } from '../../../core/services/erp-resource';
import {
  AccountEnums,
  AccountingDashboard,
  AccountingSettings,
  AccountingSettingsPayload,
  ChartQuery,
  ChartResponse,
  AccountLedger,
  AccountLookup,
  AccountNode,
  AccountPayload,
  AccountRow,
  BalanceSheet,
  FiscalYearOverview,
  FiscalYearPayload,
  FiscalYearRow,
  GeneralLedger,
  IncomeStatement,
  JournalEnums,
  JournalEntryPayload,
  JournalEntryRow,
  ReportRange,
  ReversePayload,
  TrialBalance,
  toApiDate,
} from './accounting.models';

/**
 * Turns a report range into a query string.
 *
 * A string rather than a params object because `ApiService.get` takes only a
 * path — the same thing `HrReportsApi` does.
 *
 * Dates go out as `YYYY-MM-DD`: the server reads them as UTC, and sending a
 * full ISO timestamp from a browser in `UTC+3` would pull a range's first day
 * back into the previous month.
 */
function rangeQuery(range?: ReportRange): string {
  const params = new URLSearchParams();
  const from = toApiDate(range?.from);
  const to = toApiDate(range?.to);
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (range?.departmentId) params.set('departmentId', range.departmentId);
  if (range?.nonZeroOnly) params.set('nonZeroOnly', 'true');

  const query = params.toString();
  return query ? `?${query}` : '';
}

/** `apps/erp/src/modules/accounting/accounts`. */
@Injectable({ providedIn: 'root' })
export class AccountsApi extends ErpResource<AccountRow, AccountPayload> {
  static readonly PATH = 'accounts';
  readonly path = AccountsApi.PATH;

  /**
   * The whole chart, nested and in code order.
   *
   * What the chart screen renders. The hierarchy IS the artefact here — a flat
   * paginated list of accounts is not something an accountant can read — so this
   * is preferred over `list()` everywhere except a picker or a search.
   */
  tree(): Observable<AccountNode[]> {
    return this.api.get<AccountNode[]>(`${this.path}/tree`);
  }

  /**
   * The chart screen's read: one level (or three), with balances as of a date.
   *
   * Preferred over `tree()` for the screen — that one returns every account with
   * no figures, which is the right shape for a parent picker and the wrong one
   * for a table somebody reads money off. `summary` comes back only when
   * `parentId` is absent, so an expand call leaves the top strip alone.
   */
  chart(query: ChartQuery = {}): Observable<ChartResponse> {
    const params = new URLSearchParams();
    if (query.parentId) params.set('parentId', query.parentId);
    if (query.depth) params.set('depth', String(query.depth));
    const asOf = toApiDate(query.asOfDate);
    if (asOf) params.set('asOfDate', asOf);
    if (query.accountType) params.set('accountType', query.accountType);
    if (query.hideZero) params.set('hideZero', 'true');
    if (query.revealId) params.set('revealId', query.revealId);

    const qs = params.toString();
    return this.api.get<ChartResponse>(`${this.path}/chart${qs ? '?' + qs : ''}`);
  }

  /** The `type` and `normalBalance` vocabularies, for the form selects. */
  enums(): Observable<AccountEnums> {
    return this.api.get<AccountEnums>(`${this.path}/enums`);
  }

  /**
   * The typed lookup.
   *
   * The server already filters it to LEAF, ACTIVE accounts, which is exactly
   * what a journal line may reference — so a picker built on this cannot offer
   * an account the entry would then be refused for.
   */
  override lookup(search?: string): Observable<AccountLookup[]> {
    return this.api.lookup<AccountLookup>(`${this.path}/lookup`, search);
  }

  /** Sub-accounts of one account — the delete guard's "what is under this". */
  children(parentId: ObjectId, query?: ListQuery): Observable<Paginated<AccountRow>> {
    return this.list({ ...query, columns: { ...query?.columns, parentId } });
  }
}

/**
 * `apps/erp/src/modules/accounting/settings` — one document, so no id anywhere.
 *
 * Not an `ErpResource`: a singleton is read and edited, never created, listed
 * or deleted. The first `GET` creates it, so the screen never has a
 * "not configured yet" branch of its own.
 */
@Injectable({ providedIn: 'root' })
export class AccountingSettingsApi {
  static readonly PATH = 'accounting-settings';

  private readonly api = inject(ApiService);
  private readonly path = AccountingSettingsApi.PATH;

  current(): Observable<AccountingSettings> {
    return this.api.get<AccountingSettings>(this.path);
  }

  /**
   * Saves the switch, the mapping, or both.
   *
   * **`payroll` replaces the whole block** — whatever it omits is cleared. The
   * form therefore submits every picker, including the ones nobody touched.
   */
  update(payload: AccountingSettingsPayload): Observable<AccountingSettings> {
    return this.api.patch<AccountingSettings>(this.path, payload);
  }
}

/** `apps/erp/src/modules/accounting/fiscal-years`. */
@Injectable({ providedIn: 'root' })
export class FiscalYearsApi extends ErpResource<FiscalYearRow, FiscalYearPayload> {
  static readonly PATH = 'fiscal-years';
  readonly path = FiscalYearsApi.PATH;

  /** The year's months with what each carries — the closing screen. */
  overview(id: ObjectId): Observable<FiscalYearOverview> {
    return this.api.get<FiscalYearOverview>(`${this.path}/${id}/overview`);
  }

  /**
   * Lock one month (`erp_fiscal_years:close`).
   *
   * Refused while any draft still sits in the period: closing over one strands
   * it — it can never be posted, and nobody looking at the month would see it.
   * Offer the drafts first; `JournalEntriesApi.draftsInPeriod` is that list.
   */
  closePeriod(id: ObjectId, period: string): Observable<FiscalYearRow> {
    return this.api.post<FiscalYearRow>(
      `${this.path}/${id}/periods/${period}/close`,
      {},
    );
  }

  /**
   * Unlock one month again.
   *
   * A period reopen is ordinary practice — a late adjustment has to land
   * somewhere. A closed YEAR has no counterpart, deliberately.
   */
  reopenPeriod(id: ObjectId, period: string): Observable<FiscalYearRow> {
    return this.api.post<FiscalYearRow>(
      `${this.path}/${id}/periods/${period}/reopen`,
      {},
    );
  }

  /** Close the year, and every month in it. **Final** — there is no reopen. */
  closeYear(id: ObjectId): Observable<FiscalYearRow> {
    return this.api.post<FiscalYearRow>(`${this.path}/${id}/close`, {});
  }
}

/** `apps/erp/src/modules/accounting/journal-entries`. */
@Injectable({ providedIn: 'root' })
export class JournalEntriesApi extends ErpResource<
  JournalEntryRow,
  JournalEntryPayload
> {
  static readonly PATH = 'journal-entries';
  readonly path = JournalEntriesApi.PATH;

  /** The `entryStatus` and `source` vocabularies. */
  enums(): Observable<JournalEnums> {
    return this.api.get<JournalEnums>(`${this.path}/enums`);
  }

  /**
   * Commit the entry to the books (`erp_journal_entries:post`).
   *
   * A separate code from `update` on purpose: a bookkeeper can be given
   * everything except the authority to commit. Everything is re-checked
   * server-side, so an old draft can fail here on an account retired or a month
   * closed since it was written.
   */
  post(id: ObjectId): Observable<JournalEntryRow> {
    return this.api.post<JournalEntryRow>(`${this.path}/${id}/post`, {});
  }

  /**
   * Undo a posted entry with an equal and opposite one.
   *
   * Returns the NEW entry. The original flips to `reversed` and keeps its place
   * in the books — so the caller must refetch rather than patching one row: two
   * documents changed.
   */
  reverse(id: ObjectId, payload: ReversePayload = {}): Observable<JournalEntryRow> {
    return this.api.post<JournalEntryRow>(`${this.path}/${id}/reverse`, payload);
  }

  /**
   * The unposted entries of one period.
   *
   * Exactly the list a blocked period-close needs to show: those drafts are why
   * the close was refused, and posting or deleting them is the only way forward.
   */
  draftsInPeriod(period: string, query?: ListQuery): Observable<Paginated<JournalEntryRow>> {
    return this.list({
      ...query,
      columns: { ...query?.columns, period, entryStatus: 'draft' },
    });
  }

  /** Every entry touching one account — the register filtered to a ledger row. */
  byAccount(accountId: ObjectId, query?: ListQuery): Observable<Paginated<JournalEntryRow>> {
    return this.list({
      ...query,
      columns: { ...query?.columns, 'lines.accountId': accountId },
    });
  }
}

/**
 * The journal's restore queue, in the shape the shared screen reads.
 *
 * That screen renders `code` + `name` for every module, and a journal entry has
 * no name — it has a **description**. Rather than bending the row type (which
 * every other screen reads) or writing a second restore screen, this adapter
 * maps one field for one consumer.
 *
 * Registered only on the `/accounting/journal-entries/deleted` route.
 */
@Injectable({ providedIn: 'root' })
export class JournalEntriesDeletedApi extends JournalEntriesApi {
  override deleted(query?: ListQuery) {
    return super
      .deleted(query)
      .pipe(
        map((page) => ({
          ...page,
          items: page.items.map((row) => ({ ...row, name: row.description })),
        })),
      );
  }
}

/**
 * `apps/erp/src/modules/accounting/reports` — the four things the books produce.
 *
 * Not an `ErpResource`: there is no collection here, no create and no id. Every
 * route is guarded on `erp_journal_entries:view`, because what they read IS the
 * journal — a report permission of its own would be a way to see the factory's
 * figures without holding the code that governs them.
 */
@Injectable({ providedIn: 'root' })
export class AccountingReportsApi {
  static readonly PATH = 'accounting-reports';

  private readonly api = inject(ApiService);
  private readonly path = AccountingReportsApi.PATH;

  /**
   * The landing screen's figures — the position, the year, the month, and what
   * is still unposted.
   *
   * One call rather than four: a landing screen that fires a request per card
   * renders in pieces. `calendar: null` means no fiscal year covers today, which
   * is what a fresh installation looks like.
   */
  dashboard(asAt?: Date | string): Observable<AccountingDashboard> {
    const date = toApiDate(asAt);
    return this.api.get<AccountingDashboard>(
      `${this.path}/dashboard${date ? `?asAt=${date}` : ''}`,
    );
  }

  /** Every account, its two totals, and whether the books balance. */
  trialBalance(range?: ReportRange): Observable<TrialBalance> {
    return this.api.get<TrialBalance>(
      `${this.path}/trial-balance${rangeQuery(range)}`,
    );
  }

  /** One account's statement, oldest first, with a running balance. */
  ledger(accountId: ObjectId, range?: ReportRange): Observable<AccountLedger> {
    return this.api.get<AccountLedger>(
      `${this.path}/ledger/${accountId}${rangeQuery(range)}`,
    );
  }

  /**
   * The GENERAL ledger: every account's statement in one document.
   *
   * ONE request whatever the size of the chart — the server composes it from
   * three aggregations rather than two per account.
   *
   * `includeEmpty` keeps the accounts that neither opened with a balance nor
   * moved. They are dropped by default because a general ledger is read as a
   * narrative, and forty accounts reporting nothing bury the ones where
   * something happened — the opposite of the trial balance, which is read as a
   * census of the chart and lists every row.
   */
  generalLedger(
    range?: ReportRange & { includeEmpty?: boolean },
  ): Observable<GeneralLedger> {
    const query = rangeQuery(range);
    const suffix = range?.includeEmpty
      ? `${query ? `${query}&` : '?'}includeEmpty=true`
      : query;
    return this.api.get<GeneralLedger>(`${this.path}/general-ledger${suffix}`);
  }

  /** Revenue less expenses over a stretch of time. */
  incomeStatement(range?: ReportRange): Observable<IncomeStatement> {
    return this.api.get<IncomeStatement>(
      `${this.path}/income-statement${rangeQuery(range)}`,
    );
  }

  /** What the factory owns and owes as at a date — a snapshot, not a range. */
  balanceSheet(asAt?: Date | string): Observable<BalanceSheet> {
    const date = toApiDate(asAt);
    return this.api.get<BalanceSheet>(
      `${this.path}/balance-sheet${date ? `?asAt=${date}` : ''}`,
    );
  }
}
