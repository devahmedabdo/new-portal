import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * The books — `apps/erp/src/modules/accounting`.
 *
 * Four contracts, and four guides beside the code they describe:
 * `accounts/FRONTEND.md`, `fiscal-years/FRONTEND.md`,
 * `journal-entries/FRONTEND.md`, `reports/FRONTEND.md`.
 *
 * Two properties of this API shape everything in this folder:
 *
 *  - **Nothing is stored.** No account carries a balance; every figure in every
 *    report is an aggregation over the journal, computed per request. So a
 *    report is never cached across a write, and a balance never arrives on an
 *    account row.
 *  - **A posted entry is immutable.** The server refuses to edit or delete one,
 *    so the UI must not offer to. The correction is a reversal, which creates a
 *    second entry and leaves both in the books.
 */

// ─────────────────────────────────────────────────────────────
// Chart of accounts
// ─────────────────────────────────────────────────────────────

/** The five kinds of account, and the whole of double entry's arithmetic. */
export type AccountType = 'asset' | 'liability' | 'equity' | 'revenue' | 'expense';

/** Which side an account's increases land on. Derived from `type`, never sent. */
export type NormalBalance = 'debit' | 'credit';

/**
 * The account types, in the order a balance sheet and an income statement print
 * them — assets, liabilities, equity, then revenue and expenses.
 *
 * Declared here rather than read from `GET /accounts/enums` only for ORDER: the
 * enums endpoint is the authority on which types exist, and this list is what
 * puts them in the sequence an accountant expects instead of alphabetical.
 */
export const ACCOUNT_TYPES: readonly AccountType[] = [
  'asset',
  'liability',
  'equity',
  'revenue',
  'expense',
] as const;

/** Debit-side types. The one place the sign of a balance is decided client-side. */
const DEBIT_TYPES: readonly AccountType[] = ['asset', 'expense'] as const;

export function normalBalanceOf(type: AccountType): NormalBalance {
  return DEBIT_TYPES.includes(type) ? 'debit' : 'credit';
}

export interface AccountRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  type: AccountType;
  parentId?: ObjectId | null;
  /** A heading: totalled from its children, and no entry may be posted to it. */
  isGroup: boolean;
  level: number;
  description?: string;
  isActive: boolean;
  /** Populated on a list read. */
  parent?: { _id: ObjectId; code: string; name: LocalizedText } | null;
}

/** One node of `GET /accounts/tree` — already nested and in code order. */
export interface AccountNode {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  type: AccountType;
  normalBalance: NormalBalance;
  isGroup: boolean;
  isActive: boolean;
  level: number;
  children: AccountNode[];
}

export interface AccountPayload {
  /** REQUIRED, unlike every other ERP code: the numbering IS the chart. */
  code: string;
  name: LocalizedText;
  type: AccountType;
  parentId?: ObjectId;
  isGroup?: boolean;
  description?: string;
  isActive?: boolean;
}

export interface AccountEnums {
  types: AccountType[];
  normalBalances: NormalBalance[];
}

/** A `/accounts/lookup` row — leaf, active accounts only, as the server filters. */
export interface AccountLookup {
  _id: ObjectId;
  label: string;
  code: string;
  name: LocalizedText;
  type: AccountType;
  level: number;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

// ─────────────────────────────────────────────────────────────
// Fiscal years
// ─────────────────────────────────────────────────────────────

/**
 * `yearStatus`, never `status` — that one is the soft-delete column. Putting
 * "closed" there would hide a closed year from its own listing.
 */
export type FiscalYearStatus = 'open' | 'closed';

export interface FiscalPeriod {
  /** `YYYY-MM`. */
  period: string;
  month: number;
  startDate: string;
  endDate: string;
  /** A closed month refuses new entries. This is the lock used day to day. */
  isClosed: boolean;
  closedAt?: string | null;
  closedBy?: ObjectId | null;
}

export interface FiscalYearRow extends SoftDeletable {
  code: string;
  name: string;
  year: number;
  startDate: string;
  endDate: string;
  yearStatus: FiscalYearStatus;
  periods: FiscalPeriod[];
  closedAt?: string | null;
  notes?: string;
}

export interface FiscalYearPayload {
  name: string;
  year: number;
  code?: string;
  startDate?: string;
  endDate?: string;
  notes?: string;
}

/** A period plus what it carries — `GET /fiscal-years/:id/overview`. */
export interface FiscalPeriodOverview extends FiscalPeriod {
  entries: number;
  /**
   * The period's debit total. One side is enough: a posted entry balances, so
   * its debits ARE the money that moved.
   */
  total: number;
}

export interface FiscalYearOverview {
  year: FiscalYearRow;
  periods: FiscalPeriodOverview[];
}

// ─────────────────────────────────────────────────────────────
// Journal entries
// ─────────────────────────────────────────────────────────────

/**
 * Where an entry stands.
 *
 * `reversed` is **still in the books** — it and its reversal are equal and
 * opposite, so they net to zero only if both are counted. Any total this app
 * computes itself must include it.
 */
export type JournalEntryStatus = 'draft' | 'posted' | 'reversed';

/** What produced the entry, so a figure can be traced to its cause. */
export type JournalSource = 'manual' | 'payroll' | 'inventory' | 'reversal';

export interface JournalLine {
  accountId: ObjectId;
  /**
   * **Always in the base currency**, whatever the entry was written in.
   *
   * Every report sums these two columns without knowing currencies exist. Never
   * display them as the entry's own currency — a foreign entry's `debit` is the
   * converted figure, and the typed one is `foreignDebit`.
   */
  debit: number;
  credit: number;
  /**
   * What the line said in the entry's own currency, when that is not the base.
   *
   * A record, never an input to arithmetic. Absent on an ordinary base-currency
   * entry, which is what leaves every existing row untouched.
   */
  foreignDebit?: number;
  foreignCredit?: number;
  /** A string on a hand-keyed entry, { ar, en } on an automatic one. */
  description?: LocalizedText | string;
  departmentId?: ObjectId | null;
  /** Resolved by `GET /journal-entries/:id` only, never on a list read. */
  account?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    type: AccountType;
  } | null;
}

export interface JournalEntryRow extends SoftDeletable {
  code: string;
  date: string;
  fiscalYearId: ObjectId;
  /** `YYYY-MM`, resolved from `date` server-side. */
  period: string;
  /**
   * A STRING when a person typed it, `{ ar, en }` when the system wrote it.
   *
   * Render it with `| localized` — the pipe passes a plain string straight
   * through, so one spelling covers both shapes. A bare `{{ description }}`
   * prints `[object Object]` on every automatic entry, which compiles.
   */
  description: LocalizedText | string;
  reference?: string;
  lines: JournalLine[];
  /** Derived from the lines. Equal on anything that could be posted. */
  totalDebit: number;
  totalCredit: number;
  entryStatus: JournalEntryStatus;
  source: JournalSource;
  postedAt?: string | null;
  postedBy?: ObjectId | null;
  /** On a correcting entry: the one it undoes. */
  reversalOf?: ObjectId | null;
  /** On the original: the entry that undid it. */
  reversedBy?: ObjectId | null;
  /**
   * Written by a document — a transfer, an expense, an invoice, a payment, a
   * stock movement, a payroll run. Its correction is that document's own cancel
   * or reverse; the journal's *Reverse* is refused (`entryOwnedByDocument`).
   * Absent on rows written before the flag existed — see `canReverseByHand`.
   */
  ownedByDocument?: boolean;

  /**
   * The currency the voucher was written in. **Absent means the base currency**,
   * and an absent value is the ordinary case — do not default it to a code.
   */
  currencyCode?: string;
  /** The rate used, copied at write time. Never recalculated. */
  exchangeRate?: number;
  /** Which authority the rate came from — snapshotted, so provenance survives. */
  exchangeRateSource?: string;
  /** The day the rate was published, not the entry's own date. */
  exchangeRateDate?: string;

  notes?: string;
}

/**
 * Whether the journal screen may offer *Reverse* on this entry.
 *
 * Posted, and typed by a person. An entry a document wrote — a transfer, an
 * expense, an invoice, a payment, a stock movement, a payroll run — is refused
 * by the server (`entryOwnedByDocument`): undoing it from the journal left the
 * document saying `posted` while its books said otherwise. Its correction is the
 * document's own cancel or reverse.
 *
 * `payroll` and `inventory` are read as owned as well, because rows written
 * before `ownedByDocument` existed do not carry the flag.
 */
export function canReverseByHand(
  entry: Pick<JournalEntryRow, 'entryStatus' | 'source' | 'ownedByDocument'> | null | undefined,
): boolean {
  return (
    entry?.entryStatus === 'posted' &&
    !entry.ownedByDocument &&
    entry.source !== 'payroll' &&
    entry.source !== 'inventory'
  );
}

/** One line as the editor sends it — exactly one side carries a value. */
export interface JournalLinePayload {
  accountId: ObjectId;
  debit?: number;
  credit?: number;
  description?: string;
  departmentId?: ObjectId;
}

export interface JournalEntryPayload {
  date?: string;
  description: string;
  reference?: string;
  /**
   * The line amounts are read as figures in the entry's **own** currency and
   * converted server-side. Send what the user typed, never a pre-converted
   * figure — the server owns the multiplication and the rounding.
   */
  lines: JournalLinePayload[];
  /** Omit for a base-currency entry. Sending the base code is the same thing. */
  currencyCode?: string;
  /**
   * An override. Omitted, the server resolves the stored rate for the date and
   * **refuses** if there is none — which is the message to turn into "sync it,
   * or enter one", never a silent 1.
   */
  exchangeRate?: number;
  exchangeRateSource?: string;
  notes?: string;
}

export interface ReversePayload {
  /** Defaults to TODAY server-side, not to the original's date. */
  date?: string;
  description?: string;
}

export interface JournalEnums {
  statuses: JournalEntryStatus[];
  sources: JournalSource[];
}

/** A draft may be unbalanced; posting is what refuses one. */
export function entryDifference(row: {
  totalDebit: number;
  totalCredit: number;
}): number {
  return round2(row.totalDebit - row.totalCredit);
}

export function isEditable(row: Pick<JournalEntryRow, 'entryStatus'>): boolean {
  return row.entryStatus === 'draft';
}

// ─────────────────────────────────────────────────────────────
// Reports
// ─────────────────────────────────────────────────────────────

export interface TrialBalanceRow {
  accountId: ObjectId;
  code: string;
  name: LocalizedText;
  type: AccountType;
  normalBalance: NormalBalance;
  isGroup: boolean;
  level: number;
  debit: number;
  credit: number;
  /** Signed in the account's own direction — positive is normal. */
  balance: number;
}

export interface TrialBalance {
  rows: TrialBalanceRow[];
  totals: {
    debit: number;
    credit: number;
    /**
     * Zero on healthy books. Reported rather than asserted, because a non-zero
     * difference is something to SHOW an accountant, not an error page.
     */
    difference: number;
  };
}

export interface LedgerRow {
  entryId: ObjectId;
  code: string;
  date: string;
  period: string;
  /** The entry's own — a string when typed, { ar, en } when the system wrote it. */
  description: LocalizedText | string;
  /** The line's, when it carries one. Localized the same way. */
  lineDescription?: LocalizedText | string;
  reference?: string;
  debit: number;
  credit: number;
  /** Running, after this row. */
  balance: number;
}

export interface AccountLedger {
  account: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    type: AccountType;
    normalBalance: NormalBalance;
  };
  opening: { debit: number; credit: number; balance: number };
  rows: LedgerRow[];
  closing: { debit: number; credit: number; balance: number };
}

/**
 * One account's section of the GENERAL ledger — the same shape as
 * `AccountLedger`, plus what the account moved over the period.
 *
 * Deliberately identical below the header: the two feed the same table, and a
 * field on one and not the other is a column that renders on the single-account
 * ledger and blanks on the general one.
 */
export interface GeneralLedgerSection extends AccountLedger {
  /** The period's own debit and credit, before the opening balance. */
  movement: { debit: number; credit: number };
}

export interface GeneralLedger {
  sections: GeneralLedgerSection[];
  totals: {
    debit: number;
    credit: number;
    /** Zero on healthy books. Reported, never thrown — see the trial balance. */
    difference: number;
    accounts: number;
    entries: number;
  };
}

export interface IncomeStatement {
  range: { from?: string; to?: string };
  revenue: { rows: TrialBalanceRow[]; total: number };
  expenses: { rows: TrialBalanceRow[]; total: number };
  netProfit: number;
}

export interface BalanceSheet {
  asAt: string;
  assets: { rows: TrialBalanceRow[]; total: number };
  liabilities: { rows: TrialBalanceRow[]; total: number };
  equity: {
    rows: TrialBalanceRow[];
    /** What was contributed. */
    subtotal: number;
    /**
     * What the period earned. Carried as a line of its own because there is no
     * year-end closing entry yet, so retained earnings does not hold it — and
     * the sheet would not balance without it.
     */
    netProfit: number;
    total: number;
  };
  difference: number;
}

/**
 * `GET /accounting-reports/dashboard` — the landing screen, in one call.
 *
 * Every figure comes from the same aggregation the detail reports use, so a card
 * here can never disagree with the screen it links to.
 */
export interface AccountingDashboard {
  asAt: string;
  /**
   * `null` when no fiscal year covers today — the state of a fresh
   * installation, and the signal to send the user to `/accounting/fiscal-years`
   * before offering a New entry button: without a year, every entry is refused.
   */
  calendar: {
    _id: ObjectId;
    code: string;
    name: string;
    year: number;
    yearStatus: FiscalYearStatus;
    /** `YYYY-MM` of today. */
    period: string;
    /** Whether today's month still accepts entries. */
    periodIsClosed: boolean;
    closedPeriods: number;
    totalPeriods: number;
  } | null;
  position: {
    assets: number;
    liabilities: number;
    equity: number;
    /** Zero on healthy books. Shown, never treated as an error. */
    difference: number;
  };
  /** The FISCAL year to date, not the last 365 days. */
  yearToDate: { revenue: number; expenses: number; netProfit: number };
  month: {
    period: string;
    revenue: number;
    expenses: number;
    netProfit: number;
  };
  /** Unposted entries, anywhere. A period cannot close while any remain. */
  drafts: number;
}

export interface ReportRange {
  from?: string;
  to?: string;
  departmentId?: ObjectId;
  nonZeroOnly?: boolean;
}

// ─────────────────────────────────────────────────────────────
// Shared helpers
// ─────────────────────────────────────────────────────────────

/**
 * Money is compared and summed at two places, the way the server rounds it.
 *
 * Not for display — that is the locale's job — but for the editor's running
 * difference, where `0.1 + 0.2 !== 0.3` would show a balanced entry as off by
 * a billionth and disable the Post button for it.
 */
export function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

/** `YYYY-MM-DD` in UTC, which is what every date field on this API expects. */
export function toApiDate(value: Date | string | null | undefined): string | undefined {
  if (!value) return undefined;
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return undefined;
  return date.toISOString().slice(0, 10);
}

/** The `YYYY-MM` period a date falls in. */
export function periodOf(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  return `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
}

// ─────────────────────────────────────────────────────────────
// The chart screen — GET /accounts/chart
// ─────────────────────────────────────────────────────────────

/**
 * The endpoint serves **the level being looked at**, with balances as of a date.
 *
 * A real chart runs to a few hundred accounts, so the screen never loads all of
 * them: the first call returns the roots (or three levels, from the level
 * pills), and each chevron is one `parentId` call spliced into that node.
 */
export interface ChartQuery {
  /** The children of this account — the expand-a-node call. */
  parentId?: ObjectId;
  /** 1–3. Deeper than that, expand a node. */
  depth?: number;
  /** Balances are read as of the end of this day. Defaults to today. */
  asOfDate?: string;
  /** CSV of account types. Applies to the TOP level only. */
  accountType?: string;
  /** Drop accounts whose subtree balance is zero. */
  hideZero?: boolean;
  /** Expand the branch down to this account, whatever `depth` says. */
  revealId?: ObjectId;
}

export interface ChartNode {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  description?: string;
  /**
   * The parent-account notice — a steer away from adding sub-accounts by hand
   * under a parent another module owns.
   *
   * Always `null` in this product today (nothing auto-creates an account), but
   * the screen renders it, so the day something does there is no client change.
   */
  hint: null | { url: string; message: { ar: string; en: string } };
  accountType: AccountType;
  normalBalance: NormalBalance;
  /** Style it, never filter on it — a hidden retired account reads as missing. */
  isActive: boolean;
  /** System-owned: offer no delete. */
  isSystem: boolean;
  parentId: ObjectId | null;
  /**
   * The account's REAL number of direct children, whatever this response
   * loaded — so `childrenCount > 0` with an empty `children` means "there is
   * more, fetch it". That is what the chevron reads.
   */
  childrenCount: number;
  /** No children and not a heading, so an entry can land here. */
  isPostable: boolean;
  /**
   * **Debit-positive**, and the sum of the account's whole subtree.
   *
   * A credit balance is negative: render `abs()` in the credit column when it is
   * below zero, in the debit column otherwise. Never add a parent and its
   * children together — the parent already contains them.
   */
  balance: number;
  children: ChartNode[];
}

export interface ChartSummaryRoot {
  _id: ObjectId;
  code: string;
  name: LocalizedText;
  accountType: AccountType;
  normalBalance: NormalBalance;
  balance: number;
}

export interface ChartResponse {
  asOfDate: string;
  /** `null` on an expand call — it belongs to the first load, so keep the strip. */
  summary: {
    roots: ChartSummaryRoot[];
    difference: number;
    isBalanced: boolean;
  } | null;
  accounts: ChartNode[];
}

/** The level pills. Three is the cap; deeper than that, expand a node. */
export const CHART_DEPTHS: readonly number[] = [1, 2, 3] as const;

/**
 * Which column a debit-positive balance belongs in.
 *
 * The one place the screen decides it, because getting it wrong puts a
 * liability in the debit column and reads as the factory being owed money it
 * owes.
 */
export function balanceSide(balance: number): 'debit' | 'credit' | 'zero' {
  if (!balance) return 'zero';
  return balance > 0 ? 'debit' : 'credit';
}

// ─────────────────────────────────────────────────────────────
// Settings — the mapping automatic entries land on
// ─────────────────────────────────────────────────────────────

/**
 * The slots a payroll entry can land on, in the order the screen shows them.
 *
 * Declared here rather than derived from the response, because an empty mapping
 * comes back as `{}` — the screen has to know which pickers to draw before it
 * knows what is in them.
 */
/**
 * Where a stock movement can land. Also the order the settings screen shows.
 *
 * There is no slot for a TRANSFER, deliberately: inventory is one asset
 * account, so a transfer would debit and credit it for the same amount and
 * book nothing.
 */
export const INVENTORY_ACCOUNT_SLOTS = [
  'inventoryAssetId',
  'goodsReceivedNotInvoicedId',
  'workInProgressId',
  'consumptionId',
  'wasteId',
  'costOfGoodsSoldId',
  'adjustmentId',
  'openingBalanceId',
  /** Material issued to a work order — its own account, so the figure is findable. */
  'maintenanceExpenseId',
] as const;

export type InventoryAccountSlot = (typeof INVENTORY_ACCOUNT_SLOTS)[number];

/**
 * Where an invoice or a payment can land.
 *
 * `cashAccountId` is separate from payroll's `paymentAccountId`: a factory
 * routinely pays wages from one account and suppliers from another, and one
 * field would make that unsayable. Pointing both at the same account is the
 * ordinary case and costs nothing.
 */
export const RECEIVABLE_ACCOUNT_SLOTS = [
  'accountsReceivableId',
  'accountsPayableId',
  'salesRevenueId',
  'cashAccountId',
  'exchangeGainId',
  'exchangeLossId',
  /** Output tax owed to the state — a LIABILITY, never revenue. */
  'salesTaxPayableId',
  /** Input tax the factory reclaims — an ASSET. */
  'purchaseTaxRecoverableId',
] as const;

export type ReceivableAccountSlot = (typeof RECEIVABLE_ACCOUNT_SLOTS)[number];

export const PAYROLL_ACCOUNT_SLOTS = [
  'salariesExpenseId',
  'accruedSalariesId',
  'deductionsId',
  'advancesId',
  'taxId',
  'paymentAccountId',
] as const;

export type PayrollAccountSlot = (typeof PAYROLL_ACCOUNT_SLOTS)[number];

/**
 * The slots an operating expense can land on.
 *
 * Short, because most of an expense entry is NOT configured here: the debit
 * comes from the expense category the voucher named, which is the whole reason
 * that catalogue exists. A kind-of-spending-to-account table in the settings
 * would be the category list again, in a second place, free to fall behind it.
 */
export const EXPENSE_ACCOUNT_SLOTS = [
  'expensesPayableId',
  'defaultPaymentAccountId',
  'recoverableTaxId',
] as const;

export type ExpenseAccountSlot = (typeof EXPENSE_ACCOUNT_SLOTS)[number];

/**
 * The one slot a treasury transfer can land on.
 *
 * A transfer's two real accounts come from the treasury records themselves, so
 * only the bank's charge is configurable here — and even that is a fallback the
 * voucher may override.
 */
export const TREASURY_ACCOUNT_SLOTS = ['bankChargesId'] as const;

export type TreasuryAccountSlot = (typeof TREASURY_ACCOUNT_SLOTS)[number];

export interface TreasuryAccounts {
  /**
   * Where a transfer charge lands when the voucher names no account of its own.
   *
   * Optional even when the switch is on: a factory that only ever walks cash to
   * the branch pays no charge, and the server demands this only at the moment a
   * transfer actually carries a fee.
   */
  bankChargesId?: string;
}

export interface ExpenseAccounts {
  /**
   * What the factory owes on bills it has not paid — and deliberately NOT
   * `accountsPayableId`.
   *
   * An unpaid expense in accounts payable would show in the AP balance and in
   * NO aging list, because the payables aging reads purchase invoices and
   * nothing else. Pointing both slots at one account recreates exactly that.
   */
  expensesPayableId?: string;
  /** Where a PAID voucher that names no account of its own leaves from. */
  defaultPaymentAccountId?: string;
  /**
   * Where recoverable tax lands — an ASSET, not a cost.
   *
   * Optional even when the rest is mapped: a factory whose tax is not
   * reclaimable never types the figure, and the posting demands the account
   * only when a voucher actually carries one.
   */
  recoverableTaxId?: string;
}

export type PayrollAccounts = Partial<Record<PayrollAccountSlot, ObjectId>>;

export interface InventoryAccounts {
  inventoryAssetId?: string;
  goodsReceivedNotInvoicedId?: string;
  workInProgressId?: string;
  consumptionId?: string;
  wasteId?: string;
  costOfGoodsSoldId?: string;
  adjustmentId?: string;
  openingBalanceId?: string;
  /**
   * Where material issued to a work order lands.
   *
   * OPTIONAL, unlike the other eight: a factory that never issues stock to
   * maintenance has nothing to map, and demanding it would block a switch the
   * rest of the mapping is ready for.
   */
  maintenanceExpenseId?: string;
}

export interface ReceivableAccounts {
  accountsReceivableId?: string;
  accountsPayableId?: string;
  salesRevenueId?: string;
  cashAccountId?: string;
  /**
   * Where an exchange difference lands.
   *
   * Optional even when the rest of the block is mapped: an installation that
   * never transacts in a foreign currency has no difference to book. They are
   * demanded at the moment one actually arises.
   */
  exchangeGainId?: string;
  exchangeLossId?: string;
  /**
   * Where output tax lands. A LIABILITY: collected on the state's behalf.
   *
   * Optional, like the exchange accounts — demanded only when an invoice
   * actually carries a tax, so a factory below the registration threshold maps
   * neither and nothing fails.
   */
  salesTaxPayableId?: string;
  /** Where recoverable input tax lands. An ASSET. Optional, same rule. */
  purchaseTaxRecoverableId?: string;
}

export interface InventoryAccounts {
  inventoryAssetId?: string;
  goodsReceivedNotInvoicedId?: string;
  workInProgressId?: string;
  consumptionId?: string;
  wasteId?: string;
  costOfGoodsSoldId?: string;
  adjustmentId?: string;
  openingBalanceId?: string;
}

export interface ReceivableAccounts {
  accountsReceivableId?: string;
  accountsPayableId?: string;
  salesRevenueId?: string;
  cashAccountId?: string;
  /**
   * Where an exchange difference lands.
   *
   * Optional even when the rest of the block is mapped: an installation that
   * never transacts in a foreign currency has no difference to book. They are
   * demanded at the moment one actually arises.
   */
  exchangeGainId?: string;
  exchangeLossId?: string;
}

export interface AccountingSettings {
  _id: ObjectId;
  /** Off until the factory maps its accounts and says so. */
  autoPostPayroll: boolean;
  payroll: PayrollAccounts;
  /** Off until the stock accounts are mapped. Same rule, same consequence. */
  autoPostInventory: boolean;
  inventory: InventoryAccounts;
  /**
   * Off until the receivable and payable accounts are mapped.
   *
   * Once on, a purchase invoice DEBITS goods-received-not-invoiced — the
   * account that until this layer existed only ever grew — and a sales invoice
   * CREDITS revenue, which nothing in this ERP had ever done.
   */
  autoPostInvoices: boolean;
  receivables: ReceivableAccounts;
  /**
   * Off until the expense accounts are mapped.
   *
   * Once on, an expense voucher debits the account its CATEGORY names and
   * credits either the till it was paid from or accrued expenses — which is how
   * electricity, fuel, rent and petty cash reach the books at all, instead of
   * through a hand-typed journal entry.
   */
  autoPostExpenses: boolean;
  expenses: ExpenseAccounts;
  /**
   * Off until somebody turns it on.
   *
   * While it is off a posted transfer books NO journal entry and
   * `journalEntryId` stays null — the document is still the factory's record of
   * the movement, but the books do not know about it.
   */
  autoPostTreasury: boolean;
  treasury: TreasuryAccounts;
  notes?: string;
}

/**
 * What the screen sends.
 *
 * Each block — `payroll`, `inventory`, `receivables` — is a **whole block:
 * whatever it omits is cleared.** There is no "clear this one" value, since the
 * server folds `null` to `undefined` app-wide, so the form always submits every
 * picker in a block it touches. Omit a block entirely to change only its switch.
 *
 * The three are independent: sending one never disturbs the others.
 */
export interface AccountingSettingsPayload {
  autoPostPayroll?: boolean;
  payroll?: Partial<Record<PayrollAccountSlot, ObjectId | undefined>>;
  autoPostInventory?: boolean;
  inventory?: Partial<Record<InventoryAccountSlot, ObjectId | undefined>>;
  autoPostInvoices?: boolean;
  receivables?: Partial<Record<ReceivableAccountSlot, ObjectId | undefined>>;
  autoPostExpenses?: boolean;
  expenses?: Partial<Record<ExpenseAccountSlot, ObjectId | undefined>>;
  autoPostTreasury?: boolean;
  treasury?: Partial<Record<TreasuryAccountSlot, ObjectId | undefined>>;
  notes?: string;
}

/**
 * The slots a run cannot post without, whatever else it produced.
 *
 * The others are conditional server-side — a period with no tax needs no tax
 * account — so the screen only *blocks* on these two and merely warns about the
 * rest. Claiming more would stop a factory that withholds nothing.
 */
export const REQUIRED_PAYROLL_SLOTS: readonly PayrollAccountSlot[] = [
  'salariesExpenseId',
  'accruedSalariesId',
] as const;

/** Whether the switch can be turned on at all. */
export function canAutoPost(payroll: PayrollAccounts): boolean {
  return REQUIRED_PAYROLL_SLOTS.every((slot) => !!payroll[slot]);
}
