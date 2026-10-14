/**
 * The whole domain, in one file.
 *
 * Convoys is an offline application: there is no API and no server to be the
 * authority, so these interfaces ARE the schema. Everything is stored as JSON
 * under a versioned key (see `local-db.ts`), which is also why every record
 * carries its own `id` and timestamps rather than leaning on a backend to
 * assign them.
 *
 * The one structural decision worth stating up front: a visit stores a COPY of
 * every test it contains (`VisitTest`), not a reference into the price list.
 * Re-pricing a test next month, or deleting it, must not silently rewrite what
 * a patient was charged in a convoy that already closed.
 */

export type Id = string;

export type Gender = 'male' | 'female';

/** One row of the price list — the lab's catalogue of what it can run. */
export interface LabTest {
  id: Id;
  /** The lab's own code, typed at the keyboard during registration. Unique. */
  code: string;
  name: string;
  /** What the patient pays. */
  price: number;
  /**
   * The convoy team's cut of that price, in currency (not a percentage —
   * that is how the old list carried it). `price - team` is the lab's share.
   */
  team: number;
  category: string;
  /** A retired test stays in history but disappears from registration. */
  active: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * A test as it was charged, frozen into the visit at the moment it was added.
 * `testId` is kept only so the UI can point back at the catalogue row when it
 * still exists; nothing reads a price through it.
 */
export interface VisitTest {
  testId: Id | null;
  code: string;
  name: string;
  price: number;
  team: number;
}

/**
 * One instalment against a visit.
 *
 * The previous app kept a single `pay` number, so a patient who paid twice
 * overwrote their own history and the accounts screen could not say when the
 * money actually came in. Payments are a ledger here; `paid` is derived.
 */
export interface Payment {
  id: Id;
  amount: number;
  at: string;
  note: string;
}

/** A patient's registration in one convoy. */
export interface Visit {
  id: Id;
  /** Sequential, human-facing, never reused — what the lab calls out loud. */
  code: number;
  convoyId: Id;
  name: string;
  /** Free text: the old data holds "6 months" as often as "34". */
  age: string;
  gender: Gender | null;
  phone: string;
  doctor: string;
  tests: VisitTest[];
  /** Currency off the gross. Comes out of the lab's share, not the team's. */
  discount: number;
  payments: Payment[];
  /** Whether the printed result has been handed over. */
  delivered: boolean;
  deliveredAt: string | null;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

/**
 * A single field trip: a day, a place, and everyone registered there.
 *
 * The old app had no such grouping — every patient ever registered sat in one
 * list, so "convoy revenue" on the accounts screen actually meant "revenue
 * since the app was installed". Money is now scoped to the convoy it was
 * earned in.
 */
export interface Convoy {
  id: Id;
  name: string;
  place: string;
  /** ISO date (yyyy-mm-dd) — the day the convoy runs. */
  date: string;
  notes: string;
  /** Closed convoys accept no new registrations; their records stay editable. */
  closed: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Lab identity, printed on every receipt and report. */
export interface LabSettings {
  labName: string;
  phone: string;
  address: string;
  receiptNote: string;
}

export const DEFAULT_SETTINGS: LabSettings = {
  labName: 'معمل المحور',
  phone: '',
  address: '',
  receiptNote: '',
};

/** Payment state of a visit, as the badges read it. */
export type PaymentState = 'paid' | 'partial' | 'unpaid';
