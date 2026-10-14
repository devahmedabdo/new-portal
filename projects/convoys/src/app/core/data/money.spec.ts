import { convoyTotals, round2, testBreakdown, toNumber, visitTotals } from './money';
import { Visit, VisitTest } from './models';

/**
 * The books are the one thing in this app that cannot be re-derived from
 * anywhere else if they come out wrong, so the arithmetic is pinned here.
 * Each case is one of the mistakes the previous app actually made.
 */

const test = (code: string, price: number, team = 0): VisitTest => ({
  testId: code,
  code,
  name: `Test ${code}`,
  price,
  team,
});

function visit(overrides: Partial<Visit> = {}): Visit {
  return {
    id: overrides.id ?? 'v1',
    code: overrides.code ?? 1,
    convoyId: overrides.convoyId ?? 'c1',
    name: overrides.name ?? 'Patient',
    age: '',
    gender: null,
    phone: '',
    doctor: '',
    tests: overrides.tests ?? [test('1', 100, 30)],
    discount: overrides.discount ?? 0,
    payments: overrides.payments ?? [],
    delivered: overrides.delivered ?? false,
    deliveredAt: null,
    notes: '',
    createdAt: '2026-08-27T09:00:00.000Z',
    updatedAt: '2026-08-27T09:00:00.000Z',
  };
}

describe('money', () => {
  it('coerces the strings the old data is full of', () => {
    expect(toNumber('150')).toBe(150);
    expect(toNumber('')).toBe(0);
    expect(toNumber(undefined)).toBe(0);
    // The dot inside "ج.م" used to poison a strip-everything-else parse.
    expect(toNumber('12.5 ج.م')).toBe(12.5);
    expect(toNumber('1,250')).toBe(1250);
    // Typed on an Arabic keyboard.
    expect(toNumber('٥٠')).toBe(50);
    expect(round2(0.1 + 0.2)).toBe(0.3);
  });

  it('nets the discount off the gross and the payments off the net', () => {
    const totals = visitTotals(
      visit({
        tests: [test('1', 100), test('2', 50)],
        discount: 20,
        payments: [{ id: 'p1', amount: 100, at: '', note: '' }],
      }),
    );

    expect(totals.gross).toBe(150);
    expect(totals.net).toBe(130);
    expect(totals.paid).toBe(100);
    expect(totals.due).toBe(30);
    expect(totals.state).toBe('partial');
  });

  it('reports an overpayment instead of a negative balance', () => {
    const totals = visitTotals(
      visit({ tests: [test('1', 100)], payments: [{ id: 'p1', amount: 120, at: '', note: '' }] }),
    );

    expect(totals.due).toBe(0);
    expect(totals.overpaid).toBe(20);
    expect(totals.state).toBe('paid');
  });

  it('takes the discount out of the lab share, never the team share', () => {
    const totals = visitTotals(visit({ tests: [test('1', 100, 30)], discount: 10 }));

    expect(totals.team).toBe(30);
    expect(totals.lab).toBe(60);
    expect(totals.net).toBe(90);
  });

  it('caps a discount at the gross rather than inventing credit', () => {
    const totals = visitTotals(visit({ tests: [test('1', 100)], discount: 250 }));

    expect(totals.discount).toBe(100);
    expect(totals.net).toBe(0);
    expect(totals.state).toBe('paid');
  });

  it('splits the convoy over everything billed, not only what was collected', () => {
    // The old screen skipped an unpaid patient's tests entirely when working
    // out the team's cut, so a convoy with debts under-reported it to nearly
    // nothing. Both patients count here; only `collected` differs.
    const totals = convoyTotals([
      visit({
        id: 'a',
        tests: [test('1', 100, 30)],
        payments: [{ id: 'p', amount: 100, at: '', note: '' }],
      }),
      visit({ id: 'b', tests: [test('2', 200, 50)] }),
    ]);

    expect(totals.billed).toBe(300);
    expect(totals.collected).toBe(100);
    expect(totals.due).toBe(200);
    expect(totals.team).toBe(80);
    expect(totals.lab).toBe(220);
    expect(totals.debtors).toBe(1);
  });

  it('groups the test mix by code, most billed first', () => {
    const rows = testBreakdown([
      visit({ id: 'a', tests: [test('1', 100, 20), test('2', 50)] }),
      visit({ id: 'b', tests: [test('1', 100, 20)] }),
    ]);

    expect(rows[0]).toEqual({ code: '1', name: 'Test 1', count: 2, gross: 200, team: 40 });
    expect(rows[1].code).toBe('2');
  });
});
