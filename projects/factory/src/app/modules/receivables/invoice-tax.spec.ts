import { describe, expect, it } from 'vitest';

import {
  PurchaseInvoiceRow,
  SalesInvoiceRow,
  remainingOf,
} from './data-access/receivables.models';

/**
 * The three money figures on an invoice, and which of them is a fact.
 *
 * ## Only ONE of the three is typed
 *
 * `subtotalAmount` is Σ of the lines and `totalAmount` is `subtotal + tax`.
 * Both are derived server-side and stripped if sent, so the only figure a user
 * supplies is the tax — which is why the forms show a live grand total: it is
 * the one number whose effect they cannot otherwise see before saving.
 *
 * ## Why the tax is typed rather than computed
 *
 * There is no rate table in this ERP and deliberately is not one. A rate is
 * policy the factory states, exemptions and zero-rated goods are real, and a
 * table that guessed would be wrong SILENTLY on exactly the invoices that
 * matter. The expense voucher already made this call; invoices follow it.
 *
 * ## The two taxes are opposite kinds of thing
 *
 * Output tax is a LIABILITY collected on the state's behalf — crediting it to
 * revenue would overstate turnover by the whole of it, and the income statement
 * would balance while describing a larger business than the one that exists.
 * Input tax is an ASSET the factory reclaims — folding it into the GRNI debit
 * would clear more than the receipt ever credited and leave that account short
 * by the tax for ever.
 *
 * Both of those are entry-shape rules the server owns. What this file pins is
 * the arithmetic the SCREEN mirrors, because a client total that disagrees with
 * the server's is the kind of difference nobody can explain.
 */

const round2 = (v: number) => Math.round(v * 100) / 100;

/** What the forms compute, extracted so the assertion is about the rule. */
function grandTotal(lines: { quantity: number; unitPrice: number }[], tax: number) {
  const subtotal = round2(
    lines.reduce((sum, l) => sum + (Number(l.quantity) || 0) * (Number(l.unitPrice) || 0), 0),
  );
  return round2(subtotal + (Number(tax) || 0));
}

describe('what an invoice totals', () => {
  it('adds the tax to the lines rather than folding it in', () => {
    // 4,000 kg at 15 is 60,000 of goods; 14% VAT is 8,400 on top. The customer
    // owes 68,400 and revenue is 60,000 — two different figures, and treating
    // them as one is the whole reason the tax has its own field.
    expect(grandTotal([{ quantity: 4000, unitPrice: 15 }], 8400)).toBe(68400);
  });

  it('is the subtotal itself when nothing was charged', () => {
    // Below the registration threshold, or a zero-rated export.
    expect(grandTotal([{ quantity: 4000, unitPrice: 15 }], 0)).toBe(60000);
  });

  it('treats an untyped tax and a zero tax as the same thing', () => {
    expect(grandTotal([{ quantity: 100, unitPrice: 5 }], 0)).toBe(500);
    expect(grandTotal([{ quantity: 100, unitPrice: 5 }], Number(''))).toBe(500);
  });

  it('rounds to the piastre rather than carrying binary noise', () => {
    expect(grandTotal([{ quantity: 3, unitPrice: 0.1 }], 0.2)).toBe(0.5);
  });

  it('sums several lines before taxing', () => {
    expect(
      grandTotal(
        [
          { quantity: 1000, unitPrice: 5 },
          { quantity: 2000, unitPrice: 7.5 },
        ],
        2800,
      ),
    ).toBe(22800);
  });
});

describe('what is still owed counts the TAX too', () => {
  it('ages the whole invoice, not just the goods', () => {
    /*
     * The customer owes the tax as well — it is on the invoice they were sent.
     * Ageing only the subtotal would report a debt smaller than the one being
     * chased, and the aging list would never close.
     */
    const invoice = { totalAmount: 68400, paidAmount: 0 } as Pick<
      SalesInvoiceRow,
      'totalAmount' | 'paidAmount'
    >;
    expect(remainingOf(invoice)).toBe(68400);
  });

  it('closes only when the tax has been paid as well', () => {
    const part = { totalAmount: 68400, paidAmount: 60000 } as Pick<
      PurchaseInvoiceRow,
      'totalAmount' | 'paidAmount'
    >;
    // Paying the goods and not the tax leaves 8,400 outstanding, not zero.
    expect(remainingOf(part)).toBe(8400);
  });
});
