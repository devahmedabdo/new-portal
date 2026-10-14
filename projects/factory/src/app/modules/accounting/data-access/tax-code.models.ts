import { LocalizedText, ObjectId, SoftDeletable } from '../../../core/models/erp.models';

/**
 * Which side of the trade a code may be used on.
 *
 * Most codes are `both` — 14% is 14% whether the factory charges it or pays it.
 * The distinction earns its place on the ones that are not: an export is
 * zero-rated on the way out and means nothing on the way in, and offering it on
 * a purchase invoice is offering a choice that can only be a mistake.
 */
export type TaxCodeAppliesTo = 'sales' | 'purchase' | 'both';

export const TAX_CODE_APPLIES_TO: readonly TaxCodeAppliesTo[] = [
  'both',
  'sales',
  'purchase',
];

/**
 * A rate the factory has decided to apply.
 *
 * ## `rate` is a PERCENT
 *
 * `14` means fourteen percent — stored the way it is spoken and printed, so the
 * catalogue, the invoice and the return all show one number.
 *
 * **Zero is a real value and is not the same as absent.** An export is
 * zero-rated, which differs from exempt, which differs again from a taxable
 * sale nobody taxed. Three states, and this catalogue is what makes them
 * sayable — so a form must be able to save `0` without treating it as blank.
 *
 * ## The rate is COPIED onto the invoice, never read live
 *
 * Every invoice snapshots `taxRate` at the moment it is written. Raising 14% to
 * 15% next year re-prices nothing already invoiced, so an invoice screen shows
 * `invoice.taxRate` and never the rate of the code it names. On an old invoice
 * the two will differ, and the invoice is right.
 */
export interface TaxCodeRow extends SoftDeletable {
  code: string;
  name: LocalizedText;
  /** Percent, `0…100`. */
  rate: number;
  appliesTo: TaxCodeAppliesTo;
  /**
   * Not soft-delete. A superseded rate is deactivated and keeps answering for
   * the invoices raised under it; it just stops being offered on a new one.
   */
  isActive: boolean;
  notes?: string;
}

export interface TaxCodePayload {
  code?: string;
  name?: LocalizedText;
  rate?: number;
  appliesTo?: TaxCodeAppliesTo;
  isActive?: boolean;
  notes?: string;
}

/**
 * What `/tax-codes/lookup` carries on each row.
 *
 * The rate rides along on purpose: an invoice form has to compute the tax the
 * moment a code is picked, and a second request per pick to learn a number the
 * first one already knows is a round trip for nothing.
 */
export interface TaxCodeLookup {
  _id: ObjectId;
  label: string;
  code?: string;
  rate: number;
  appliesTo: TaxCodeAppliesTo;
  /** Keeps the row assignable to the generic `LookupItem`, which has one too. */
  [key: string]: unknown;
}

/**
 * `subtotal × rate ÷ 100`, rounded to two places.
 *
 * Written as the **exact** expression the server evaluates —
 * `round2((subtotal * rate) / 100)` — rather than an equivalent one. The two
 * agree to the piastre on every figure this way, and a client that computed a
 * tax the server then recomputed differently would show one number and save
 * another.
 *
 * **Multiply before dividing.** `subtotal * (rate / 100)` rounds every exact
 * half-way figure the wrong way, which is the bug the goods-receipt percentage
 * already had once.
 */
export function taxOf(subtotal: number, rate: number): number {
  const value = ((Number(subtotal) || 0) * (Number(rate) || 0)) / 100;
  return Math.round(value * 100) / 100;
}

/** Codes usable on one side of the trade — `both` always qualifies. */
export function codesForSide(
  rows: readonly TaxCodeLookup[],
  side: 'sales' | 'purchase',
): TaxCodeLookup[] {
  return rows.filter(
    (row) => row.appliesTo === side || row.appliesTo === 'both' || !row.appliesTo,
  );
}
