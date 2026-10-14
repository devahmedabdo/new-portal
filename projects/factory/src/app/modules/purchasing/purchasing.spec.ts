import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import {
  acceptedOf,
  canApproveOrder,
  canCancelOrder,
  canReverseReceipt,
  formatMoney,
  formatQuantity,
  GoodsReceiptStatus,
  hasRole,
  isOverrun,
  netWeightOf,
  orderIsEditable,
  orderIsReceivable,
  orderProgress,
  orderTone,
  PurchaseOrderStatus,
  receiptIsEditable,
  receiptTone,
  WEIGHT_TOLERANCE_KG,
  weightGap,
} from './data-access/purchasing.models';

/**
 * The purchasing screens' client-side arithmetic and guards.
 *
 * Everything here is pure, and every case is one where getting it wrong would
 * produce a plausible number rather than an error:
 *
 *  - an accepted quantity that disagrees with the three inputs it comes from;
 *  - a weighbridge tolerance that differs from the server's, so the form warns
 *    about a save that would succeed or stays silent about one that will fail;
 *  - a progress bar clamped at 100%, which hides an over-delivery;
 *  - a `can*` guard that offers an action the server refuses.
 */

const SERVER_ORDER_STATUSES: PurchaseOrderStatus[] = [
  'draft',
  'approved',
  'partially_received',
  'received',
  'cancelled',
];

const SERVER_RECEIPT_STATUSES: GoodsReceiptStatus[] = [
  'draft',
  'posted',
  'reversed',
];

function bundle(lang: 'ar' | 'en'): any {
  return (lang === 'ar' ? arBundle : enBundle) as any;
}

describe('the four quantities on a receipt line', () => {
  /**
   * `received − deduction − rejected = accepted`.
   *
   * The client computes this for display and the server computes it again on
   * save. They must agree, or the storekeeper decides against one figure and the
   * ledger records another.
   */
  it('derives the accepted quantity from the three inputs', () => {
    expect(
      acceptedOf({
        receivedQuantity: 12200,
        deductionQuantity: 400,
        rejectedQuantity: 300,
      }),
    ).toBe(11500);
  });

  it('treats an absent deduction or rejection as zero, like the server', () => {
    expect(acceptedOf({ receivedQuantity: 1000 })).toBe(1000);
    expect(
      acceptedOf({ receivedQuantity: 1000, deductionQuantity: null, rejectedQuantity: undefined }),
    ).toBe(1000);
  });

  /**
   * Clamped at zero, never negative.
   *
   * An over-typed deduction should read as "nothing accepted" while the operator
   * is still typing. A negative would render as a nonsense figure and, worse,
   * a negative line total.
   */
  it('never goes negative', () => {
    expect(
      acceptedOf({
        receivedQuantity: 1000,
        deductionQuantity: 600,
        rejectedQuantity: 600,
      }),
    ).toBe(0);
  });

  /** Grammes survive: the server rounds quantities to three places too. */
  it('keeps three decimal places', () => {
    expect(
      acceptedOf({ receivedQuantity: 1000.125, deductionQuantity: 0.025 }),
    ).toBe(1000.1);
  });

  /**
   * The overrun flag is what turns a clamped zero into a visible error.
   *
   * Without it, an over-typed deduction would silently read as a legitimate
   * "nothing accepted" — and the server's refusal would then look arbitrary.
   */
  it('flags a deduction plus rejection above what arrived', () => {
    expect(
      isOverrun({
        receivedQuantity: 1000,
        deductionQuantity: 600,
        rejectedQuantity: 600,
      }),
    ).toBe(true);
    expect(
      isOverrun({
        receivedQuantity: 1000,
        deductionQuantity: 400,
        rejectedQuantity: 300,
      }),
    ).toBe(false);
  });

  /** Exactly consumed is legal, not an overrun — the server allows it too. */
  it('does not flag a load consumed exactly', () => {
    expect(
      isOverrun({
        receivedQuantity: 1000,
        deductionQuantity: 0,
        rejectedQuantity: 1000,
      }),
    ).toBe(false);
  });
});

describe('the weighbridge', () => {
  it('derives the net weight from gross less tare', () => {
    expect(netWeightOf({ grossWeight: 26200, tareWeight: 14000 })).toBe(12200);
  });

  /**
   * No gross weight means no weighbridge was used.
   *
   * A delivery of chemicals in drums is counted, not weighed, and the whole
   * cross-check must be skipped — a zero net with a non-zero lines total would
   * otherwise fire the mismatch warning on every counted delivery.
   */
  it('is zero when no gross weight was taken', () => {
    expect(netWeightOf({})).toBe(0);
    expect(netWeightOf({ tareWeight: 14000 })).toBe(0);
    expect(weightGap({}, [{ receivedQuantity: 500 }])).toBe(0);
  });

  it('measures the gap between the scale and the lines', () => {
    const receipt = { grossWeight: 26200, tareWeight: 14000 }; // net 12,200
    expect(weightGap(receipt, [{ receivedQuantity: 12200 }])).toBe(0);
    expect(weightGap(receipt, [{ receivedQuantity: 12500 }])).toBe(300);
    expect(weightGap(receipt, [{ receivedQuantity: 12000 }])).toBe(-200);
  });

  it('sums several lines against one truck', () => {
    const receipt = { grossWeight: 20000, tareWeight: 14000 }; // net 6,000
    expect(
      weightGap(receipt, [
        { receivedQuantity: 4000 },
        { receivedQuantity: 2000 },
      ]),
    ).toBe(0);
  });

  /**
   * The tolerance is MIRRORED from the server, not chosen here.
   *
   * If the two ever differed, the form would either warn about a save that
   * succeeds or stay silent about one that fails — and the second is the kind of
   * surprise that makes people stop trusting the screen.
   */
  it('uses the scale resolution the server uses', () => {
    expect(WEIGHT_TOLERANCE_KG).toBe(10);
  });
});

describe('the order guards', () => {
  it('treats only a draft as editable', () => {
    expect(orderIsEditable({ orderStatus: 'draft' })).toBe(true);
    for (const status of SERVER_ORDER_STATUSES.filter((s) => s !== 'draft')) {
      expect(orderIsEditable({ orderStatus: status }), status).toBe(false);
    }
  });

  it('offers approval only on a draft', () => {
    expect(canApproveOrder({ orderStatus: 'draft' })).toBe(true);
    expect(canApproveOrder({ orderStatus: 'approved' })).toBe(false);
    expect(canApproveOrder({ orderStatus: 'cancelled' })).toBe(false);
  });

  /**
   * Receipts may only be booked against `approved` or `partially_received`.
   *
   * A picker that offered a draft order would be offering a save the server
   * refuses with `orderNotApproved`.
   */
  it('accepts a receipt only against an approved or part-received order', () => {
    expect(orderIsReceivable({ orderStatus: 'approved' })).toBe(true);
    expect(orderIsReceivable({ orderStatus: 'partially_received' })).toBe(true);
    expect(orderIsReceivable({ orderStatus: 'draft' })).toBe(false);
    expect(orderIsReceivable({ orderStatus: 'received' })).toBe(false);
    expect(orderIsReceivable({ orderStatus: 'cancelled' })).toBe(false);
  });

  /**
   * An order that has received anything cannot be cancelled — the material is
   * in the yard, and an order marked cancelled with stock behind it contradicts
   * the ledger.
   */
  it('refuses cancellation once something has arrived', () => {
    expect(
      canCancelOrder({
        orderStatus: 'approved',
        lines: [{ receivedQuantity: 0 } as any],
      }),
    ).toBe(true);
    expect(
      canCancelOrder({
        orderStatus: 'partially_received',
        lines: [{ receivedQuantity: 500 } as any],
      }),
    ).toBe(false);
    expect(canCancelOrder({ orderStatus: 'cancelled', lines: [] })).toBe(false);
  });
});

describe('order progress', () => {
  const order = (ordered: number, received: number) => ({
    lines: [{ quantity: ordered, receivedQuantity: received } as any],
  });

  it('is the received share of what was ordered', () => {
    expect(orderProgress(order(20000, 0))).toBe(0);
    expect(orderProgress(order(20000, 11500))).toBe(58);
    expect(orderProgress(order(20000, 20000))).toBe(100);
  });

  /**
   * **NOT clamped at 100.**
   *
   * An over-delivery is normal here — a load is whatever the weighbridge says —
   * and a bar pinned at full says the opposite of what happened. The variance is
   * the thing a buyer opens the screen to see.
   */
  it('goes above 100 on an over-delivery', () => {
    expect(orderProgress(order(20000, 23500))).toBe(118);
  });

  it('handles an order with nothing ordered without dividing by zero', () => {
    expect(orderProgress({ lines: [] })).toBe(0);
    expect(orderProgress(order(0, 0))).toBe(0);
  });

  it('sums across lines', () => {
    expect(
      orderProgress({
        lines: [
          { quantity: 1000, receivedQuantity: 1000 } as any,
          { quantity: 1000, receivedQuantity: 0 } as any,
        ],
      }),
    ).toBe(50);
  });
});

describe('the receipt guards', () => {
  it('treats only a draft as editable', () => {
    expect(receiptIsEditable({ receiptStatus: 'draft' })).toBe(true);
    expect(receiptIsEditable({ receiptStatus: 'posted' })).toBe(false);
    expect(receiptIsEditable({ receiptStatus: 'reversed' })).toBe(false);
  });

  it('offers a reversal only on a posted receipt', () => {
    expect(canReverseReceipt({ receiptStatus: 'posted' })).toBe(true);
    expect(canReverseReceipt({ receiptStatus: 'draft' })).toBe(false);
    expect(canReverseReceipt({ receiptStatus: 'reversed' })).toBe(false);
  });
});

describe('partner roles', () => {
  /** A partner with neither role appears in no picker; the server refuses it. */
  it('requires at least one role', () => {
    expect(hasRole({ isSupplier: false, isCustomer: false })).toBe(false);
    expect(hasRole({ isSupplier: true, isCustomer: false })).toBe(true);
    expect(hasRole({ isSupplier: false, isCustomer: true })).toBe(true);
  });

  /** Both at once — the case a single `partnerType` enum could not express. */
  it('allows both at once', () => {
    expect(hasRole({ isSupplier: true, isCustomer: true })).toBe(true);
  });
});

describe('the tones', () => {
  it('gives every order status a tone', () => {
    for (const status of SERVER_ORDER_STATUSES) {
      expect(orderTone(status), status).toBeTruthy();
    }
  });

  /**
   * A reversed receipt is a normal, visible state — `warning`, not neutral.
   *
   * A gate log that styled it as nothing would let a reversal read as an
   * ordinary delivery.
   */
  it('separates the three receipt statuses', () => {
    const tones = SERVER_RECEIPT_STATUSES.map(receiptTone);
    expect(new Set(tones).size).toBe(3);
    expect(receiptTone('reversed')).toBe('warning');
    expect(receiptTone('posted')).toBe('success');
  });

  /** Cancelled is an error tone, received a success — they are opposite outcomes. */
  it('distinguishes cancelled from received', () => {
    expect(orderTone('cancelled')).toBe('error');
    expect(orderTone('received')).toBe('success');
  });
});

describe('the formatters', () => {
  it('keeps grammes on a quantity and piastres on money', () => {
    expect(formatQuantity(12200.125)).toBe('12,200.125');
    expect(formatMoney(12200.125)).toBe('12,200.13');
  });

  it('distinguishes absent from zero', () => {
    expect(formatQuantity(null)).toBe('—');
    expect(formatQuantity(0)).toBe('0');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(0)).toBe('0.00');
  });
});

describe('the translation keys the screens use', () => {
  it.each(['ar', 'en'] as const)('labels every order status in %s', (lang) => {
    const labels = bundle(lang).factory.orderStatus ?? {};
    const missing = SERVER_ORDER_STATUSES.filter((s) => !labels[s]);
    expect(missing, `missing factory.orderStatus.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels every receipt status in %s', (lang) => {
    const labels = bundle(lang).factory.receiptStatus ?? {};
    const missing = SERVER_RECEIPT_STATUSES.filter((s) => !labels[s]);
    expect(missing, `missing factory.receiptStatus.* in ${lang}`).toEqual([]);
  });

  /**
   * Half-translated is the failure mode that survives review, because the
   * reviewer reads one language.
   */
  it.each([
    'purchasing',
    'orderStatus',
    'receiptStatus',
    'partners',
    'purchaseOrders',
    'goodsReceipts',
    'supplierQuality',
  ])('declares the same %s keys in both locales', (block) => {
    const leaves = (obj: any, prefix = ''): string[] => {
      if (!obj || typeof obj !== 'object') return [prefix];
      return Object.entries(obj).flatMap(([key, value]) =>
        leaves(value, prefix ? `${prefix}.${key}` : key),
      );
    };

    const ar = leaves(bundle('ar').factory[block]).sort();
    const en = leaves(bundle('en').factory[block]).sort();
    expect(ar.length, `factory.${block} is empty`).toBeGreaterThan(0);
    expect(ar, `factory.${block} keys differ between locales`).toEqual(en);
  });
});
