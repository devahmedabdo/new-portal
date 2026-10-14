import { visitTotals } from './money';
import { normalizeVisit } from './visits.store';

/**
 * Reading the previous app's `patients` export.
 *
 * Its shape is not ours: one lump `pay` instead of a payment ledger,
 * `disscount` (its spelling), `done` for delivery, `doctorName`, and a
 * `Date.toDateString()` string where an ISO timestamp belongs. Anything that
 * fails to survive the trip is a patient's balance silently changing, so the
 * mapping is pinned.
 */
describe('normalizeVisit (legacy rows)', () => {
  const legacy = {
    code: 12,
    name: 'أحمد عبده',
    age: '34',
    phone: '01000000000',
    doctorName: 'د. سيد',
    pay: '150',
    disscount: '20',
    done: true,
    date: 'Tue Aug 27 2024',
    total: 400,
    tests: [
      { code: '230', name: 'CBC', price: '60' },
      { code: '1', name: 'Fasting Blood Glucose', price: '15', team: '5' },
    ],
  };

  it('turns the single `pay` field into the first ledger entry', () => {
    const visit = normalizeVisit(legacy)!;

    expect(visit.payments).toHaveLength(1);
    expect(visit.payments[0].amount).toBe(150);
    // Dated to the visit: the ledger has to start somewhere and that is the
    // only date the old row carried.
    expect(visit.payments[0].at).toBe(visit.createdAt);
  });

  it('reads the misspelled discount and the delivery flag', () => {
    const visit = normalizeVisit(legacy)!;

    expect(visit.discount).toBe(20);
    expect(visit.delivered).toBe(true);
    expect(visit.deliveredAt).toBe(visit.createdAt);
    expect(visit.doctor).toBe('د. سيد');
  });

  it('recomputes the totals from the rows rather than trusting the stored one', () => {
    const totals = visitTotals(normalizeVisit(legacy)!);

    // The old row claimed `total: 400`; its own tests come to 75.
    expect(totals.gross).toBe(75);
    expect(totals.net).toBe(55);
    expect(totals.paid).toBe(150);
    expect(totals.overpaid).toBe(95);
  });

  it('keeps a team share only where the old row declared one', () => {
    const visit = normalizeVisit(legacy)!;

    expect(visit.tests[0].team).toBe(0);
    expect(visit.tests[1].team).toBe(5);
  });

  it('refuses a row with no patient name', () => {
    expect(normalizeVisit({ code: 3, tests: [] })).toBeNull();
    expect(normalizeVisit(null)).toBeNull();
  });

  it('caps a team share that exceeds the price it belongs to', () => {
    const visit = normalizeVisit({
      name: 'x',
      tests: [{ code: '1', name: 'T', price: '50', team: '80' }],
    })!;

    expect(visit.tests[0].team).toBe(50);
  });
});
