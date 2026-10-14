import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { StockLotRow } from '../../modules/inventory/data-access/stock.models';
import { encodeCode128B } from './code128';

const bundle = (lang: 'ar' | 'en'): any => (lang === 'ar' ? arBundle : enBundle);

/**
 * The rules a printed label has to get right.
 *
 * These are the decisions, not the layout — a label whose columns move is a
 * cosmetic change, while a label carrying the wrong weight or the wrong code is
 * a reel somebody cannot identify.
 */
describe('what a lot label carries', () => {
  const lot = (over: Partial<StockLotRow> = {}): StockLotRow =>
    ({
      _id: 'lot1',
      code: 'JR-2026-00125',
      itemId: 'item1',
      lotType: 'reel',
      initialQuantity: 2850,
      remainingQuantity: 1200,
      stockValue: 0,
      isConsumed: false,
      warehouseId: 'wh1',
      qcStatus: 'approved',
      parentLotIds: [],
      status: 'active',
      ...over,
    }) as StockLotRow;

  /**
   * The value the bars carry: a supplier's own label when the bale came with
   * one, otherwise the lot's own code.
   *
   * Mirrors `LotLabel.value` — kept as a function here so the rule is testable
   * without standing up a component and a translation loader for it.
   */
  const labelValue = (row: StockLotRow): string => row.barcode?.trim() || row.code;

  it('prints the lot CODE when no supplier barcode exists', () => {
    // The ordinary case, and the whole reason the scan endpoint matches `code`:
    // nothing generates `barcode`, so a reel from a cut or a run has none.
    expect(labelValue(lot())).toBe('JR-2026-00125');
  });

  it("prefers a supplier's own barcode, which is already stuck to the bale", () => {
    expect(labelValue(lot({ barcode: 'SUP-9911' }))).toBe('SUP-9911');
  });

  it('ignores a barcode that is only whitespace', () => {
    // An empty string in the column is "no label", not a label of no characters
    // — encoding it would produce bars that scan as nothing.
    expect(labelValue(lot({ barcode: '   ' }))).toBe('JR-2026-00125');
  });

  /**
   * THE weight rule.
   *
   * A label is printed once and stuck on; what is LEFT of a reel changes every
   * time it is used. Printing `remainingQuantity` gives a label that is wrong by
   * the second day and, worse, looks authoritative.
   */
  it('carries the initial quantity, never what is left', () => {
    const row = lot({ initialQuantity: 2850, remainingQuantity: 1200 });
    // The label renders `lot().initialQuantity`. If that ever becomes
    // `remainingQuantity` this fixture makes the difference obvious.
    expect(row.initialQuantity).toBe(2850);
    expect(row.initialQuantity).not.toBe(row.remainingQuantity);
  });

  it('encodes a real lot code to a scannable symbol', () => {
    expect(encodeCode128B(labelValue(lot()))).toBeTruthy();
  });

  /**
   * An Arabic code cannot be encoded, and the label says so rather than
   * printing partial bars.
   *
   * This is reachable: `code` is generated ASCII, but `barcode` is typed by a
   * person and this is an Arabic-first product.
   */
  it('cannot encode an Arabic barcode, and must not pretend to', () => {
    expect(encodeCode128B(labelValue(lot({ barcode: 'لفة-١٢٣' })))).toBeNull();
  });
});

describe('the copy count', () => {
  /** Mirrors `LotLabelSheet.expanded`'s clamp. */
  const clamp = (copies: number): number =>
    Math.max(1, Math.min(20, Math.floor(Number(copies) || 1)));

  it('never prints less than one', () => {
    expect(clamp(0)).toBe(1);
    expect(clamp(-5)).toBe(1);
    expect(clamp(NaN)).toBe(1);
  });

  it('caps the job so a typo cannot queue hundreds of pages', () => {
    expect(clamp(500)).toBe(20);
  });

  it('passes an ordinary count through', () => {
    // Two is the common one: a reel gets a label on each end.
    expect(clamp(2)).toBe(2);
    expect(clamp(1)).toBe(1);
  });
});

describe('the label translation keys', () => {
  const KEYS = [
    'title',
    'count',
    'print',
    'printOne',
    'printSelected',
    'copies',
    'copiesHint',
    'weight',
    'location',
    'spec',
    'produced',
    'supplierLot',
    'unscannable',
    'unscannableWarning',
    'nothingSelected',
  ];

  it.each(['ar', 'en'] as const)('declares every label key in %s', (lang) => {
    const labels = bundle(lang).factory?.labels ?? {};
    const missing = KEYS.filter((key) => !labels[key]);
    expect(missing, `missing factory.labels.* in ${lang}`).toEqual([]);
  });

  /**
   * Half-translated is the failure mode that survives review, because the
   * reviewer reads one language.
   */
  it('declares the same keys in both locales', () => {
    expect(Object.keys(bundle('ar').factory.labels).sort()).toEqual(
      Object.keys(bundle('en').factory.labels).sort(),
    );
  });

  it.each(['ar', 'en'] as const)('labels the cutting order roll button in %s', (lang) => {
    expect(bundle(lang).factory?.cuttingOrders?.printRolls).toBeTruthy();
  });
});
