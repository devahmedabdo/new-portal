import { describe, expect, it } from 'vitest';

import { billingPreview, typedDiscount } from './visit-billing';

/**
 * The account panel's figures: what is owed comes off the server, the payment
 * lines are added up here. It no longer takes a discount off the share itself —
 * with tax on, only the server's calculation can say what a discount leaves.
 */
describe('the account panel figures', () => {
  // A quote for 330 of tests, CBC taxed at 14%, 50% insured, 33 discounted —
  // as `POST /visits/quote` answers it (the backend's own spec pins these).
  const quoted = {
    subtotal: 330,
    discountAmount: 33,
    taxAmount: 31.5,
    insuranceCoverage: 182.5,
    patientShare: 146,
  };

  it('shows what the server says is owed, discount and tax included', () => {
    const f = billingPreview(quoted, { discountType: 'fixed', discountValue: 33, payments: [] });
    expect(f).toMatchObject({ subtotal: 330, discount: 33, tax: 31.5, insuranceCoverage: 182.5, patientShare: 146 });
    // Not 330 − 33 − 182.5 = 114.5: that is the old sum, short by the tax.
    expect(f.remaining).toBe(146);
  });

  it('adds up split lines, and goes negative when more is paid than owed', () => {
    const f = billingPreview(quoted, {
      payments: [
        { amount: 100, method: 'cash', reference: '' },
        { amount: 56, method: 'card', reference: 'R1' },
      ],
    });
    expect(f.payingNow).toBe(156);
    expect(f.remaining).toBe(-10);
  });

  it('counts what an existing invoice was already paid', () => {
    const f = billingPreview(
      { subtotal: 320, discountAmount: 20, insuranceCoverage: 100, patientShare: 200, paidAmount: 50 },
      { payments: [{ amount: 100, method: 'cash', reference: '' }] },
    );
    expect(f.discount).toBe(20);
    expect(f.remaining).toBe(50);
  });

  it('rounds the balance to the piastre, so float noise is never an overpayment', () => {
    const f = billingPreview(
      { subtotal: 0.3, insuranceCoverage: 0, patientShare: 0.3 },
      {
        payments: [
          { amount: 0.1, method: 'cash', reference: '' },
          { amount: 0.2, method: 'card', reference: '' },
        ],
      },
    );
    expect(f.remaining).toBe(0);
  });
});

describe('the discount the panel sends to be priced', () => {
  it('sends a typed discount as the server takes it', () => {
    expect(typedDiscount({ discountType: 'percentage', discountValue: 10 })).toEqual({
      discountType: 'percentage',
      discountValue: 10,
    });
  });

  it('sends nothing for an empty or zero discount — an existing invoice keeps its own', () => {
    expect(typedDiscount({ discountType: 'fixed', discountValue: null })).toBeNull();
    expect(typedDiscount({ discountType: 'fixed', discountValue: 0 })).toBeNull();
  });

  it('sends nothing for a percentage over 100, which the panel refuses itself', () => {
    expect(typedDiscount({ discountType: 'percentage', discountValue: 120 })).toBeNull();
  });
});
