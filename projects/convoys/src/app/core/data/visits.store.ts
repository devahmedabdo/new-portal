/**
 * Visits — a patient, the tests they were charged for, and what they paid.
 */
import { Injectable, computed, inject } from '@angular/core';

import { ConvoysStore } from './convoys.store';
import { Collection, Stored, newId, nowIso } from './local-db';
import { Gender, LabTest, Payment, Visit, VisitTest } from './models';
import { toNumber, visitTotals } from './money';

function normalizeVisitTest(raw: unknown): VisitTest | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const name = String(row['name'] ?? '').trim();
  if (!name) return null;
  const price = toNumber(row['price']);
  return {
    testId: row['testId'] ? String(row['testId']) : null,
    code: String(row['code'] ?? ''),
    name,
    price,
    team: Math.min(Math.max(toNumber(row['team']), 0), price),
  };
}

function normalizePayment(raw: unknown): Payment | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const amount = toNumber(row['amount']);
  if (!amount) return null;
  return {
    id: String(row['id'] ?? newId()),
    amount,
    at: String(row['at'] ?? nowIso()),
    note: String(row['note'] ?? ''),
  };
}

/**
 * Reads any stored or imported visit, including the previous app's shape:
 * a single `pay` number instead of a ledger, `disscount` (its spelling), and
 * `done` for delivery.
 */
export function normalizeVisit(raw: unknown): Visit | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const name = String(row['name'] ?? '').trim();
  if (!name) return null;

  const createdAt = row['createdAt']
    ? String(row['createdAt'])
    : row['date']
      ? new Date(String(row['date'])).toISOString()
      : nowIso();

  const payments = Array.isArray(row['payments'])
    ? (row['payments'] as unknown[]).map(normalizePayment).filter((p): p is Payment => p !== null)
    : // Legacy: one lump `pay` with no date of its own, so it is dated to the
      // visit — the ledger has to start somewhere and that is the truth we have.
      (() => {
        const paid = toNumber(row['pay']);
        return paid > 0 ? [{ id: newId(), amount: paid, at: createdAt, note: '' }] : [];
      })();

  const delivered = !!(row['delivered'] ?? row['done']);

  return {
    id: String(row['id'] ?? newId()),
    code: Number(row['code']) || 0,
    convoyId: String(row['convoyId'] ?? ''),
    name,
    age: String(row['age'] ?? '').trim(),
    gender: (row['gender'] as Gender) ?? null,
    phone: String(row['phone'] ?? '').trim(),
    doctor: String(row['doctor'] ?? row['doctorName'] ?? '').trim(),
    tests: Array.isArray(row['tests'])
      ? (row['tests'] as unknown[]).map(normalizeVisitTest).filter((t): t is VisitTest => t !== null)
      : [],
    discount: Math.max(toNumber(row['discount'] ?? row['disscount']), 0),
    payments,
    delivered,
    deliveredAt: row['deliveredAt'] ? String(row['deliveredAt']) : delivered ? createdAt : null,
    notes: String(row['notes'] ?? ''),
    createdAt,
    updatedAt: String(row['updatedAt'] ?? createdAt),
  };
}

export interface VisitPayload {
  name: string;
  age: string;
  gender: Gender | null;
  phone: string;
  doctor: string;
  notes: string;
  discount: number;
}

/** Snapshot a catalogue row into a basket line — prices are frozen on add. */
export function toVisitTest(test: LabTest): VisitTest {
  return {
    testId: test.id,
    code: test.code,
    name: test.name,
    price: test.price,
    team: Math.min(test.team, test.price),
  };
}

@Injectable({ providedIn: 'root' })
export class VisitsStore {
  private readonly collection = new Collection<Visit>('visits', normalizeVisit);
  /**
   * The next patient number. Held separately from the rows so that deleting
   * the last visit does not hand its number to the next patient — two people
   * walking around a convoy with the same code on their receipt is the kind
   * of thing that is only discovered at the results table.
   */
  private readonly sequence = new Stored<number>('sequence', 1);
  private readonly convoys = inject(ConvoysStore);

  readonly all = this.collection.rows;
  readonly changes$ = this.collection.changes$;

  /** Everyone in the active convoy, newest first. */
  readonly current = computed(() => {
    const convoyId = this.convoys.activeIdValue();
    return this.all()
      .filter((visit) => visit.convoyId === convoyId)
      .sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  });

  byId(id: string): Visit | undefined {
    return this.collection.byId(id);
  }

  forConvoy(convoyId: string): Visit[] {
    return this.all().filter((visit) => visit.convoyId === convoyId);
  }

  countForConvoy(convoyId: string): number {
    return this.all().reduce((count, visit) => count + (visit.convoyId === convoyId ? 1 : 0), 0);
  }

  /** A name already used in the same convoy — a warning, never a block. */
  nameTaken(name: string, convoyId: string, exceptId?: string): boolean {
    const wanted = name.trim().toLowerCase();
    if (!wanted) return false;
    return this.all().some(
      (visit) =>
        visit.id !== exceptId &&
        visit.convoyId === convoyId &&
        visit.name.trim().toLowerCase() === wanted,
    );
  }

  create(input: {
    convoyId: string;
    payload: VisitPayload;
    tests: readonly VisitTest[];
    paid: number;
  }): Visit {
    const now = nowIso();
    const code = this.sequence.value();
    this.sequence.set(code + 1);

    const paid = Math.max(toNumber(input.paid), 0);

    return this.collection.insert({
      id: newId(),
      code,
      convoyId: input.convoyId,
      ...this.clean(input.payload),
      tests: [...input.tests],
      payments: paid > 0 ? [{ id: newId(), amount: paid, at: now, note: '' }] : [],
      delivered: false,
      deliveredAt: null,
      createdAt: now,
      updatedAt: now,
    });
  }

  update(id: string, payload: VisitPayload): Visit | undefined {
    return this.collection.update(id, { ...this.clean(payload), updatedAt: nowIso() });
  }

  setTests(id: string, tests: readonly VisitTest[]): Visit | undefined {
    return this.collection.update(id, { tests: [...tests], updatedAt: nowIso() });
  }

  addPayment(id: string, amount: number, note = ''): Visit | undefined {
    const visit = this.byId(id);
    if (!visit) return undefined;
    const value = Math.max(toNumber(amount), 0);
    if (!value) return visit;

    return this.collection.update(id, {
      payments: [...visit.payments, { id: newId(), amount: value, at: nowIso(), note }],
      updatedAt: nowIso(),
    });
  }

  removePayment(id: string, paymentId: string): Visit | undefined {
    const visit = this.byId(id);
    if (!visit) return undefined;
    return this.collection.update(id, {
      payments: visit.payments.filter((payment) => payment.id !== paymentId),
      updatedAt: nowIso(),
    });
  }

  /** Record whatever is still owed as one payment. */
  settle(id: string, note = ''): Visit | undefined {
    const visit = this.byId(id);
    if (!visit) return undefined;
    const { due } = visitTotals(visit);
    return due > 0 ? this.addPayment(id, due, note) : visit;
  }

  setDelivered(id: string, delivered: boolean): Visit | undefined {
    return this.collection.update(id, {
      delivered,
      deliveredAt: delivered ? nowIso() : null,
      updatedAt: nowIso(),
    });
  }

  remove(id: string): void {
    this.collection.remove(id);
  }

  removeForConvoy(convoyId: string): number {
    return this.collection.removeWhere((visit) => visit.convoyId === convoyId);
  }

  replaceAll(visits: readonly Visit[]): void {
    this.collection.replaceAll(visits);
    this.syncSequence(visits);
  }

  /**
   * Import visits from a file. Rows that name no convoy — everything the old
   * app exported — are filed into `convoyId` so an import lands somewhere the
   * user can actually see it.
   */
  importRows(raw: unknown, convoyId: string): number {
    if (!Array.isArray(raw)) return 0;
    const rows = raw
      .map((row) => normalizeVisit(row))
      .filter((row): row is Visit => row !== null)
      .map((row) => ({ ...row, convoyId: row.convoyId || convoyId }));
    if (!rows.length) return 0;

    const merged = [...this.all(), ...rows];
    this.collection.replaceAll(merged);
    this.syncSequence(merged);
    return rows.length;
  }

  /** Keep the counter ahead of every code present, after a restore or import. */
  private syncSequence(visits: readonly Visit[]): void {
    const highest = visits.reduce((max, visit) => Math.max(max, visit.code), 0);
    if (highest >= this.sequence.value()) this.sequence.set(highest + 1);
  }

  private clean(payload: VisitPayload): VisitPayload {
    return {
      name: payload.name.trim(),
      age: String(payload.age ?? '').trim(),
      gender: payload.gender ?? null,
      phone: payload.phone.trim(),
      doctor: payload.doctor.trim(),
      notes: payload.notes.trim(),
      discount: Math.max(toNumber(payload.discount), 0),
    };
  }
}
