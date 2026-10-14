import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * A till or a bank account. **Not two collections** — a cashbox and a bank
 * account are the same record with a different half filled in, and every
 * voucher that names one would otherwise have to say which of two collections
 * it meant.
 */
export type TreasuryAccountType = 'cashbox' | 'bank';

export const TREASURY_ACCOUNT_TYPES: TreasuryAccountType[] = ['cashbox', 'bank'];

/**
 * Where a transfer stands.
 *
 * `transferStatus`, never `status` — that one is the soft-delete lifecycle
 * every ERP record has, and both can be true of one row at once.
 *
 * `reversed` is not "cancelled". The row **still counts**, together with the
 * transfer that undid it: they net to zero only if both are summed.
 */
export type TransferStatus = 'draft' | 'posted' | 'reversed';

export const TRANSFER_STATUSES: TransferStatus[] = ['draft', 'posted', 'reversed'];

/**
 * A place the factory's money actually is.
 *
 * ## It holds NO BALANCE, and that is the design
 *
 * There is no balance field here and no endpoint that returns one. What a till
 * contains is the sum of the vouchers that touched it, exactly as stock on hand
 * is the sum of the movements. A stored balance is a second opinion that drifts
 * from the ledger, and the drift is invisible until somebody counts the drawer.
 *
 * `openingBalance` is not an exception: it is a statement about ONE DAY, posted
 * once and never touched again. Label it as such — rendering it as "balance" is
 * the mistake this comment exists to prevent.
 */
export interface TreasuryAccountRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  treasuryType: TreasuryAccountType;
  /**
   * The ledger account this IS. Required, and a **leaf, active ASSET** — the
   * server refuses anything else, because cash booked to a liability still
   * balances and reports the factory's money as a debt.
   */
  accountId: ObjectId;
  /** Absent means the base currency — the ordinary case. Do not default it. */
  currencyCode?: string;
  /** A statement about one day. **Never render this as a balance.** */
  openingBalance: number;
  openingDate?: string;

  // ── the bank half — unset on a cashbox ──
  bankName?: string;
  branch?: string;
  accountNumber?: string;
  iban?: string;
  swift?: string;

  // ── the cashbox half — unset on a bank ──
  /** Who is answerable for the drawer. A till nobody owns is one nobody counts. */
  custodianId?: ObjectId | null;
  location?: string;

  isActive: boolean;
  notes?: string;

  account?: {
    _id: ObjectId;
    code: string;
    name: LocalizedText;
    type: string;
  } | null;
  custodian?: { _id: ObjectId; code: string; name: LocalizedText } | null;
}

/**
 * Money moving between two of the factory's own accounts.
 *
 * ## `amount` is what ARRIVED. `feeAmount` is on top of it
 *
 * What left the source is `amount + feeAmount`; what reached the destination is
 * `amount`. Folding the charge into the amount makes both figures wrong and
 * hides a real cost — and it still balances, which is what makes it the version
 * that survives review.
 */
export interface TransferRow extends SoftDeletable {
  code: string;
  transferDate: string;
  /** Credited. */
  fromTreasuryAccountId: ObjectId;
  /** Debited. Refused if it is the same as the source. */
  toTreasuryAccountId: ObjectId;
  /** What ARRIVED, in the base currency. */
  amount: number;
  /** What the bank took, on top of the amount. Zero on a walk to the branch. */
  feeAmount: number;
  /** Where the charge lands. Falls back to the configured bank-charges slot. */
  feeAccountId?: ObjectId | null;
  /** The cheque number, the wire reference — whatever the bank calls it. */
  instrumentNo?: string;
  transferStatus: TransferStatus;
  /** **Null when `autoPostTreasury` is off** — not a failed posting. */
  journalEntryId?: ObjectId | null;
  postedAt?: string | null;
  postedBy?: ObjectId | null;
  /** On the reversing transfer: the one it undoes. */
  reversalOf?: ObjectId | null;
  /** On the original: the transfer that undid it. */
  reversedBy?: ObjectId | null;
  reference?: string;
  notes?: string;

  fromTreasuryAccount?: TreasuryAccountRef | null;
  toTreasuryAccount?: TreasuryAccountRef | null;
}

export interface TreasuryAccountRef {
  _id: ObjectId;
  code: string;
  name?: LocalizedText;
  treasuryType?: TreasuryAccountType;
}

/**
 * A `/treasury-accounts/lookup` row.
 *
 * Richer than the usual `{ _id, label }` because the repository declares
 * `meta_fields: ['code', 'treasuryType', 'currencyCode']`. The **currency** is
 * the one that earns its place: it is what the destination picker scopes by,
 * and a bare label could not express it.
 */
export interface TreasuryAccountLookup {
  _id: ObjectId;
  label: string;
  code?: string;
  treasuryType?: TreasuryAccountType;
  /** Absent means the base currency. Both-absent is a MATCH; one-absent is not. */
  currencyCode?: string;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

// ── payloads ────────────────────────────────────────────────────────────────

export interface TreasuryAccountPayload {
  code?: string;
  name?: LocalizedText;
  treasuryType?: TreasuryAccountType;
  accountId?: ObjectId;
  currencyCode?: string;
  openingBalance?: number;
  openingDate?: string;
  bankName?: string;
  branch?: string;
  accountNumber?: string;
  iban?: string;
  swift?: string;
  custodianId?: ObjectId;
  location?: string;
  isActive?: boolean;
  notes?: string;
}

export interface TransferPayload {
  code?: string;
  transferDate?: string;
  fromTreasuryAccountId?: ObjectId;
  toTreasuryAccountId?: ObjectId;
  amount?: number;
  feeAmount?: number;
  feeAccountId?: ObjectId;
  instrumentNo?: string;
  reference?: string;
  notes?: string;
}

/** A reversal is dated when the mistake was found, not when the money moved. */
export interface ReverseTransferPayload {
  date?: string;
  description?: string;
}

// ── derived, and mirrored from the server ───────────────────────────────────

const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * What actually LEFT the source account.
 *
 * `amount + feeAmount`. The destination is credited `amount` alone, so a screen
 * that shows one figure for both ends is wrong at one of them — and it is the
 * source that a bank statement will disagree with.
 */
export function amountLeaving(
  transfer: Pick<TransferRow, 'amount' | 'feeAmount'>,
): number {
  return round2(Number(transfer.amount ?? 0) + Number(transfer.feeAmount ?? 0));
}

/** Only a draft may be edited, deleted, or posted. */
export function transferIsEditable(
  transfer: Pick<TransferRow, 'transferStatus'> | null | undefined,
): boolean {
  return transfer?.transferStatus === 'draft';
}

/** A draft is committed; anything else already has been. */
export function canPostTransfer(
  transfer: Pick<TransferRow, 'transferStatus'> | null | undefined,
): boolean {
  return transfer?.transferStatus === 'draft';
}

/**
 * Whether the correction is available.
 *
 * A posted transfer only. A draft is corrected by editing it, and one already
 * reversed has nothing left to undo — reversing a reversal is a third document
 * somebody keys deliberately.
 */
export function canReverseTransfer(
  transfer: Pick<TransferRow, 'transferStatus'> | null | undefined,
): boolean {
  return transfer?.transferStatus === 'posted';
}

/**
 * Whether a posted transfer reached the books.
 *
 * `false` is ordinary, not a failure: `autoPostTreasury` is off until the
 * factory arms it, and the document is still the record of the movement. A
 * screen that shows "posted" with no entry and says nothing invites somebody to
 * conclude the posting broke.
 */
export function hasJournalEntry(
  transfer: Pick<TransferRow, 'journalEntryId'> | null | undefined,
): boolean {
  return !!transfer?.journalEntryId;
}

/**
 * Which accounts a transfer may move TO, given where it moves from.
 *
 * Both refusals the server makes, applied to the picker so the choice is never
 * offered:
 *
 * - **the same account** — moves nothing, and posts a debit and a credit to one
 *   account, which balances and means nothing;
 * - **a different currency** — that is a CONVERSION, needing a rate and booking
 *   a gain or a loss. This ERP has no such document, and accepting it here
 *   would silently value a dollar at one pound.
 *
 * Both unset currencies match — the ordinary base-currency case. One set and
 * one unset does NOT: an account explicitly in dollars and one that inherits
 * the base are only the same if the base is dollars, and assuming so is exactly
 * the mistake the refusal exists to prevent.
 */
export function transferTargets<T extends { _id: ObjectId; currencyCode?: string }>(
  accounts: T[],
  sourceId: ObjectId | null | undefined,
): T[] {
  if (!sourceId) return accounts;
  const source = accounts.find((row) => String(row._id) === String(sourceId));
  if (!source) return accounts;

  return accounts.filter(
    (row) =>
      String(row._id) !== String(sourceId) &&
      (row.currencyCode ?? null) === (source.currencyCode ?? null),
  );
}

/**
 * Why the destination picker is empty, when it is.
 *
 * `null` when it has options. Otherwise the reason, so the form can say it —
 * "no options" on a scoped picker reads as "still loading" and leaves the user
 * hunting for a document this ERP does not have.
 */
export function noTargetReason<
  T extends { _id: ObjectId; currencyCode?: string },
>(accounts: T[], sourceId: ObjectId | null | undefined): 'none' | 'currency' | null {
  if (!sourceId) return null;
  if (transferTargets(accounts, sourceId).length > 0) return null;
  // More than one account exists and none matches, so it is the currency scope
  // rather than an empty catalogue.
  return accounts.length > 1 ? 'currency' : 'none';
}

/** The `isActive` flag, as the value the shared status badge renders. */
export function usableValue(
  row: { isActive?: boolean } | null | undefined,
): string {
  return row?.isActive ? 'true' : 'false';
}

/**
 * A money figure, grouped and to two places.
 *
 * Copied rather than imported from purchasing, for the reason every other
 * data-access folder here carries its own: reaching into a sibling module binds
 * the two together for one three-line helper.
 */
export function formatMoney(value: number | null | undefined): string {
  if (value == null) return '—';
  return Number(value).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

/** A row labelled for the shared deleted-records screen, which renders a `name`. */
export type Labelled<T> = T & { name: string | LocalizedText };
