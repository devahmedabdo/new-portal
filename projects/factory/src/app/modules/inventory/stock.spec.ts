import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import {
  canReverse,
  formatMoney,
  formatQuantity,
  isAvailable,
  isDraft,
  movementTone,
  MOVEMENT_DIRECTIONS,
  qcTone,
  StockLotRow,
  StockMovementStatus,
  StockMovementType,
} from './data-access/stock.models';
import { buildMovementLines } from './stock-movements/stock-movement-form-modal';

/**
 * The stock ledger's client-side rules.
 *
 * Everything here is pure and cheap to test, and every case is one that already
 * went wrong somewhere in this app:
 *
 *  - a status enum whose values do not match the server, which reads `undefined`
 *    forever and takes the badge, the buttons and the filter with it;
 *  - a direction table that disagrees with the server's, which turns a save into
 *    an error about a control the user never saw;
 *  - a quantity rounded to two places, which makes grammes disappear;
 *  - a translation key present in one locale only, which is broken for exactly
 *    half the users and reported by none of them.
 */

/** The lifecycle values the SERVER sends. Hard-coded on purpose: this is the contract. */
const SERVER_MOVEMENT_STATUSES: StockMovementStatus[] = [
  'draft',
  'posted',
  'reversed',
];

/**
 * Mirrors `StockMovementType` in
 * `libs/shared/src/erp/schemas/erp-stock-movement.schema.ts`.
 *
 * This list is the contract, and it is the half that drifts: `sales_return` and
 * `maintenance_issue` were added on the server and reached the screens through
 * `GET /stock-movements/enums`, which is fetched rather than hard-coded — so the
 * type picker offered two options that rendered their raw translation key, and
 * the direction table had no entry for either. Nothing failed, because this
 * list did not know about them either. **When the server enum grows, this list
 * grows first.**
 */
const SERVER_MOVEMENT_TYPES: StockMovementType[] = [
  'opening',
  'receipt',
  'issue',
  'transfer',
  'adjustment',
  'production_issue',
  'production_receipt',
  'waste',
  'return_to_supplier',
  'delivery',
  'sales_return',
  'maintenance_issue',
];

const SERVER_QC_STATUSES = ['pending', 'approved', 'rejected', 'hold'] as const;

function bundle(lang: 'ar' | 'en'): any {
  return (lang === 'ar' ? arBundle : enBundle) as any;
}

describe('the direction table', () => {
  /**
   * Every movement type must be in the table.
   *
   * A type missing from it yields `undefined`, `allowedDirections()` returns
   * `[]`, and the form silently offers no direction at all — so the line is
   * submitted with whatever was there and the server rejects it with a message
   * about a control the user never saw. `Record<K, V>` makes the compiler
   * enforce this for a type it knows about; the assertion is for a type the
   * SERVER adds that the union has not caught up with.
   */
  it('covers every movement type the server can send', () => {
    const missing = SERVER_MOVEMENT_TYPES.filter(
      (type) => !MOVEMENT_DIRECTIONS[type]?.length,
    );
    expect(missing, `movement types with no directions: ${missing}`).toEqual([]);
  });

  it('gives every type at least one direction and never an invalid one', () => {
    for (const [type, directions] of Object.entries(MOVEMENT_DIRECTIONS)) {
      expect(directions.length, `${type} has no direction`).toBeGreaterThan(0);
      for (const direction of directions) {
        expect(['in', 'out'], `${type} allows "${direction}"`).toContain(direction);
      }
    }
  });

  /**
   * Only `transfer` and `adjustment` are a CHOICE, and the form shows the
   * direction column only for those.
   *
   * If a third type ever gained both directions and this were not updated, the
   * form would decide the direction for a type where the user needs to.
   */
  it('offers a choice for exactly transfer and adjustment', () => {
    const choices = Object.entries(MOVEMENT_DIRECTIONS)
      .filter(([, directions]) => directions.length > 1)
      .map(([type]) => type)
      .sort();
    expect(choices).toEqual(['adjustment', 'transfer']);
  });

  /** A receipt books stock IN. A table that let it book out would be a bug the server catches. */
  it('keeps receipts in and issues out', () => {
    expect(MOVEMENT_DIRECTIONS.receipt).toEqual(['in']);
    expect(MOVEMENT_DIRECTIONS.production_receipt).toEqual(['in']);
    expect(MOVEMENT_DIRECTIONS.issue).toEqual(['out']);
    expect(MOVEMENT_DIRECTIONS.production_issue).toEqual(['out']);
    expect(MOVEMENT_DIRECTIONS.waste).toEqual(['out']);
    expect(MOVEMENT_DIRECTIONS.delivery).toEqual(['out']);
  });
});

describe('the lifecycle guards', () => {
  it('treats only a draft as editable', () => {
    expect(isDraft({ movementStatus: 'draft' })).toBe(true);
    expect(isDraft({ movementStatus: 'posted' })).toBe(false);
    expect(isDraft({ movementStatus: 'reversed' })).toBe(false);
  });

  /**
   * Only a POSTED movement can be reversed.
   *
   * A draft has nothing to undo, and a reversed one is already undone — offering
   * Reverse there would produce `movementAlreadyReversed` from a button that
   * looked available.
   */
  it('offers a reversal only on a posted movement', () => {
    expect(canReverse({ movementStatus: 'posted', source: 'manual' })).toBe(true);
    expect(canReverse({ movementStatus: 'draft', source: 'manual' })).toBe(false);
    expect(canReverse({ movementStatus: 'reversed', source: 'manual' })).toBe(false);
  });

  /**
   * THE regression: a movement a DOCUMENT created is not reversed here.
   *
   * Doing so moved the stock and nothing else — the goods receipt went on
   * saying `posted`, its purchase order went on counting the quantity as
   * received, and the receipt could then NEVER be reversed, because its own
   * *Reverse* calls the same endpoint and was refused with "already reversed".
   * One click, three records disagreeing and a document stuck with no way out
   * but a database edit.
   *
   * The server refuses it now. This is the screen not offering a button that
   * would certainly fail.
   */
  it('refuses to reverse a movement a document created', () => {
    for (const source of ['purchasing', 'production', 'cutting', 'sales', 'maintenance'] as const) {
      expect(canReverse({ movementStatus: 'posted', source })).toBe(false);
    }
  });

  /**
   * A hand-keyed movement and a REVERSAL both stay reversible.
   *
   * The first has no document above it. The second is what makes a wrong
   * correction correctable — undoing a reversal is how somebody who reversed
   * the wrong movement puts it back.
   */
  it('still offers it on a manual movement and on a reversal', () => {
    expect(canReverse({ movementStatus: 'posted', source: 'manual' })).toBe(true);
    expect(canReverse({ movementStatus: 'posted', source: 'reversal' })).toBe(true);
  });

  /**
   * A reversed movement is a NORMAL, visible state.
   *
   * It gets `warning`, not the neutral tone a hidden state would get, because a
   * register that hides reversed rows shows a reversal without its original and
   * appears to report negative stock — the accounting bug, on a screen.
   */
  it('gives every status a distinct tone, reversed included', () => {
    const tones = SERVER_MOVEMENT_STATUSES.map(movementTone);
    expect(new Set(tones).size).toBe(SERVER_MOVEMENT_STATUSES.length);
    expect(movementTone('reversed')).toBe('warning');
    expect(movementTone('posted')).toBe('success');
  });
});

describe('the quality tones', () => {
  it('tones every quality state the server can send', () => {
    for (const status of SERVER_QC_STATUSES) {
      expect(qcTone(status)).toBeTruthy();
    }
  });

  /**
   * `hold` is a warning, not an error: it is undecided, not condemned. A lot on
   * hold can still become approved, and colouring it like a rejection tells the
   * operator the wrong thing.
   */
  it('separates rejected from on-hold', () => {
    expect(qcTone('rejected')).toBe('error');
    expect(qcTone('hold')).toBe('warning');
    expect(qcTone('approved')).toBe('success');
  });
});

describe('lot availability', () => {
  const lot = (over: Partial<StockLotRow>): StockLotRow =>
    ({
      _id: 'a',
      code: 'JR-1',
      itemId: 'i',
      lotType: 'reel',
      initialQuantity: 2850,
      remainingQuantity: 2850,
      stockValue: 0,
      isConsumed: false,
      warehouseId: 'w',
      qcStatus: 'approved',
      parentLotIds: [],
      status: 'active',
      ...over,
    }) as StockLotRow;

  it('offers a lot that has stock and is not rejected', () => {
    expect(isAvailable(lot({}))).toBe(true);
  });

  /**
   * A consumed lot is not available however healthy its quality flag looks.
   *
   * `remainingQuantity` is DERIVED, so this is the only place the two facts meet
   * — and a picker that ignored it would offer a reel that has already shipped.
   */
  it('refuses a consumed lot', () => {
    expect(isAvailable(lot({ remainingQuantity: 0 }))).toBe(false);
  });

  it('refuses a rejected lot even with stock', () => {
    expect(isAvailable(lot({ qcStatus: 'rejected' }))).toBe(false);
  });
});

describe('the formatters', () => {
  /**
   * Quantities keep THREE places and money keeps two.
   *
   * The server rounds quantity to three deliberately — a paper mill weighs to
   * the gramme — and re-rounding to two here would silently drop them. Rounding
   * money to three would show a precision the books do not have.
   */
  it('keeps grammes on a quantity', () => {
    expect(formatQuantity(1250.125)).toBe('1,250.125');
    expect(formatMoney(1250.125)).toBe('1,250.13');
  });

  it('renders a whole quantity without trailing zeros, and money with them', () => {
    expect(formatQuantity(1000)).toBe('1,000');
    expect(formatMoney(1000)).toBe('1,000.00');
  });

  /**
   * A missing figure is an em dash, not `0`.
   *
   * Zero stock and unknown stock are different statements, and printing `0` for
   * a field the server did not send is the screen inventing a fact.
   */
  it('distinguishes absent from zero', () => {
    expect(formatQuantity(null)).toBe('—');
    expect(formatQuantity(undefined)).toBe('—');
    expect(formatQuantity(0)).toBe('0');
    expect(formatMoney(null)).toBe('—');
    expect(formatMoney(0)).toBe('0.00');
  });
});

describe('the translation keys the screens use', () => {
  /**
   * Every enum value the server can send needs a label in BOTH locales.
   *
   * The template renders `factory.movementType.<value>`, so a value with no
   * label shows the raw key. And a key present in one locale only is broken for
   * exactly half the users — the version nobody reports.
   */
  it.each(['ar', 'en'] as const)('labels every movement type in %s', (lang) => {
    const labels = bundle(lang).factory.movementType ?? {};
    const missing = SERVER_MOVEMENT_TYPES.filter((type) => !labels[type]);
    expect(missing, `missing factory.movementType.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels every movement status in %s', (lang) => {
    const labels = bundle(lang).factory.movementStatus ?? {};
    const missing = SERVER_MOVEMENT_STATUSES.filter((s) => !labels[s]);
    expect(missing, `missing factory.movementStatus.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels every quality state in %s', (lang) => {
    const labels = bundle(lang).factory.lotQcStatus ?? {};
    const missing = SERVER_QC_STATUSES.filter((s) => !labels[s]);
    expect(missing, `missing factory.lotQcStatus.* in ${lang}`).toEqual([]);
  });

  it.each(['ar', 'en'] as const)('labels both directions in %s', (lang) => {
    const labels = bundle(lang).factory.stockDirection ?? {};
    expect(labels.in, `missing factory.stockDirection.in in ${lang}`).toBeTruthy();
    expect(labels.out, `missing factory.stockDirection.out in ${lang}`).toBeTruthy();
  });

  /**
   * The two locales must declare the same keys under every stock block.
   *
   * Half-translated is the failure mode that survives review: the reviewer reads
   * one language.
   */
  it.each([
    'movementType',
    'movementStatus',
    'stockDirection',
    'stockSource',
    'lotType',
    'lotQcStatus',
    'stockMovements',
    'stockLots',
    'stockOnHand',
    'itemLedger',
    'lotTrace',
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

/**
 * The one-screen movement form, and the rule that makes it safe.
 *
 * The create modal asks for ONE line, and for a transfer it asks for a "from"
 * and a "to" instead — because a user thinks of a transfer as *move 3 tons from
 * the yard to the mill*, one act with two halls, not two rows that happen to
 * cancel. `buildMovementLines` is what turns that into the matching `out` and
 * `in`, and it is worth pinning: get it wrong and the SAVE still succeeds — a
 * draft is allowed to be unbalanced — so the mistake only appears later, at
 * Post, as `transferNotBalanced` against a form that never showed a second line.
 */
describe('the movement line builder', () => {
  const base = {
    itemId: 'i1',
    warehouseId: 'w1',
    toWarehouseId: 'w2',
    lotId: null,
    quantity: 3000,
    unitCost: null,
    direction: 'in',
  };

  it('writes a matching out and in for a transfer', () => {
    const lines = buildMovementLines({ ...base, movementType: 'transfer' });

    expect(lines).toHaveLength(2);
    expect(lines[0]).toMatchObject({ warehouseId: 'w1', direction: 'out', quantity: 3000 });
    expect(lines[1]).toMatchObject({ warehouseId: 'w2', direction: 'in', quantity: 3000 });
  });

  /** Balanced by construction: same item, same lot, same quantity on both sides. */
  it('keeps a transfer balanced per item and lot', () => {
    const lines = buildMovementLines({
      ...base,
      movementType: 'transfer',
      lotId: 'lot1',
    });

    const net = lines.reduce(
      (sum, line) => sum + (line.direction === 'in' ? line.quantity : -line.quantity),
      0,
    );
    expect(net).toBe(0);
    expect(new Set(lines.map((line) => line.lotId))).toEqual(new Set(['lot1']));
  });

  it('writes one line for every other type, in the direction it was given', () => {
    const lines = buildMovementLines({ ...base, movementType: 'receipt', direction: 'in' });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ warehouseId: 'w1', direction: 'in' });
  });

  /**
   * A lot key on an untracked item is REFUSED by the server, so an absent lot is
   * omitted rather than sent as `null` — which is still a key it has to reject.
   */
  it('omits the lot entirely when there is none', () => {
    const lines = buildMovementLines({ ...base, movementType: 'receipt' });
    expect('lotId' in lines[0]).toBe(false);
  });

  /**
   * A cost is stated on the way IN only. On an `out` line the server prices the
   * issue at the moving average when it posts; a figure sent here would override
   * the factory's own valuation with a guess, and a `0` would claim it was free.
   */
  it('sends a cost on the way in and never on the way out', () => {
    const incoming = buildMovementLines({
      ...base,
      movementType: 'receipt',
      direction: 'in',
      unitCost: 3.15,
    });
    expect(incoming[0].unitCost).toBe(3.15);

    const outgoing = buildMovementLines({
      ...base,
      movementType: 'issue',
      direction: 'out',
      unitCost: 3.15,
    });
    expect('unitCost' in outgoing[0]).toBe(false);

    // A transfer moves stock; it states no price at all.
    const transfer = buildMovementLines({
      ...base,
      movementType: 'transfer',
      unitCost: 3.15,
    });
    expect(transfer.every((line) => !('unitCost' in line))).toBe(true);
  });
});
