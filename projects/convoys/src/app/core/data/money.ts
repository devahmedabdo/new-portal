/**
 * Every number the app quotes, derived in one place.
 *
 * The previous app added money as it went (`total += patient.total - left -
 * +patient.disscount`) and stored the result, so a later edit to a visit left
 * the stored totals disagreeing with its own rows. Nothing is stored here: a
 * visit holds its tests, its discount and its payments, and every figure on
 * every screen is computed from those three.
 *
 * All arithmetic goes through `round2`. Prices are whole pounds in practice,
 * but a discount of 33.33 across three tests is enough to leave 0.009999 on a
 * "settled" balance and print a receipt that never reaches zero.
 */
import { PaymentState, Visit, VisitTest } from './models';

/** Half-up to two decimals, without the float tail. */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

const ARABIC_DIGITS = '٠١٢٣٤٥٦٧٨٩';
const PERSIAN_DIGITS = '۰۱۲۳۴۵۶۷۸۹';

/**
 * Coerce anything a form or an imported file hands us into a safe number.
 *
 * It reads the FIRST number out of the text rather than stripping everything
 * that is not a digit: "12.5 ج.م" has a dot inside the currency name, and
 * stripping left `12.5..`, which parses as NaN and silently became zero — a
 * discount that quietly disappeared.
 *
 * Arabic-Indic and Persian digits are folded to Latin ones first. The keyboard
 * on a field tablet is often Arabic, and `٥٠` typed into a price is a number
 * the user can see and the parser could not.
 */
export function toNumber(value: unknown): number {
  if (typeof value === 'number') return Number.isFinite(value) ? value : 0;

  const text = String(value ?? '')
    .replace(/[٠-٩]/g, (digit) => String(ARABIC_DIGITS.indexOf(digit)))
    .replace(/[۰-۹]/g, (digit) => String(PERSIAN_DIGITS.indexOf(digit)))
    // Thousands separators, Latin and Arabic.
    .replace(/[,٬]/g, '')
    // Arabic decimal separator.
    .replace(/٫/g, '.');

  const match = text.match(/-?\d+(?:\.\d+)?/);
  return match ? Number(match[0]) : 0;
}

const sum = (values: readonly number[]): number =>
  round2(values.reduce((total, value) => total + value, 0));

/** What the tests come to before any discount. */
export function gross(tests: readonly VisitTest[]): number {
  return sum(tests.map((test) => test.price));
}

/** The convoy team's cut — untouched by the discount, by agreement. */
export function teamShare(tests: readonly VisitTest[]): number {
  return sum(tests.map((test) => Math.min(test.team, test.price)));
}

export interface VisitTotals {
  gross: number;
  discount: number;
  /** What the patient owes: gross minus discount. */
  net: number;
  paid: number;
  /** Still owed. Negative would mean overpaid, so it is clamped at zero. */
  due: number;
  /** Overpayment, kept separate so it can be surfaced rather than hidden. */
  overpaid: number;
  team: number;
  /** The lab keeps what is left once the team is paid and the discount given. */
  lab: number;
  state: PaymentState;
}

/** Every figure a visit can show, from its own rows. */
export function visitTotals(visit: Pick<Visit, 'tests' | 'discount' | 'payments'>): VisitTotals {
  const grossTotal = gross(visit.tests);
  const discount = Math.min(Math.max(toNumber(visit.discount), 0), grossTotal);
  const net = round2(grossTotal - discount);
  const paid = sum(visit.payments.map((payment) => payment.amount));
  const balance = round2(net - paid);
  const team = teamShare(visit.tests);

  return {
    gross: grossTotal,
    discount,
    net,
    paid,
    due: Math.max(balance, 0),
    overpaid: Math.max(round2(-balance), 0),
    team,
    lab: round2(grossTotal - team - discount),
    state: paymentState(net, paid),
  };
}

function paymentState(net: number, paid: number): PaymentState {
  if (net <= 0 || paid >= net) return 'paid';
  return paid > 0 ? 'partial' : 'unpaid';
}

export interface ConvoyTotals {
  visits: number;
  tests: number;
  /** Everything billed after discounts — what the convoy was owed. */
  billed: number;
  /** Everything actually received. */
  collected: number;
  /** Still owed across every visit. */
  due: number;
  discounts: number;
  team: number;
  lab: number;
  delivered: number;
  pending: number;
  debtors: number;
}

/**
 * The convoy's books.
 *
 * The old accounts screen only counted a patient's tests toward the team and
 * lab shares if that patient had paid in full, and then subtracted their
 * discount from the lab share whether they had paid or not — so a convoy with
 * outstanding balances reported a team share of nearly zero. The split here is
 * over everything billed; what has actually been received is `collected`, and
 * the gap is `due`.
 */
export function convoyTotals(visits: readonly Visit[]): ConvoyTotals {
  const totals = visits.map((visit) => visitTotals(visit));

  return {
    visits: visits.length,
    tests: visits.reduce((count, visit) => count + visit.tests.length, 0),
    billed: sum(totals.map((t) => t.net)),
    collected: sum(totals.map((t) => t.paid)),
    due: sum(totals.map((t) => t.due)),
    discounts: sum(totals.map((t) => t.discount)),
    team: sum(totals.map((t) => t.team)),
    lab: sum(totals.map((t) => t.lab)),
    delivered: visits.filter((visit) => visit.delivered).length,
    pending: visits.filter((visit) => !visit.delivered).length,
    debtors: totals.filter((t) => t.due > 0).length,
  };
}

/** How often each test was ordered, and what it brought in. Most-billed first. */
export function testBreakdown(
  visits: readonly Visit[],
): { code: string; name: string; count: number; gross: number; team: number }[] {
  const rows = new Map<string, { code: string; name: string; count: number; gross: number; team: number }>();

  for (const visit of visits) {
    for (const test of visit.tests) {
      const row = rows.get(test.code) ?? {
        code: test.code,
        name: test.name,
        count: 0,
        gross: 0,
        team: 0,
      };
      row.count += 1;
      row.gross = round2(row.gross + test.price);
      row.team = round2(row.team + Math.min(test.team, test.price));
      rows.set(test.code, row);
    }
  }

  return [...rows.values()].sort((a, b) => b.gross - a.gross);
}
