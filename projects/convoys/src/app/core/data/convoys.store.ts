/**
 * Convoys — the field trips everything else is scoped to.
 *
 * One of them is "active" at any time: registration files new patients into
 * it, and the home, lab and accounts screens read it. The choice is persisted,
 * so re-opening the app on the morning of a convoy lands where it was left.
 */
import { Injectable, computed, inject } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';

import { Collection, Stored, newId, nowIso } from './local-db';
import { Convoy } from './models';

function normalizeConvoy(raw: unknown): Convoy | null {
  if (!raw || typeof raw !== 'object') return null;
  const row = raw as Record<string, unknown>;
  const createdAt = String(row['createdAt'] ?? nowIso());
  return {
    id: String(row['id'] ?? newId()),
    name: String(row['name'] ?? '').trim(),
    place: String(row['place'] ?? '').trim(),
    date: String(row['date'] ?? createdAt.slice(0, 10)),
    notes: String(row['notes'] ?? ''),
    closed: !!row['closed'],
    createdAt,
    updatedAt: String(row['updatedAt'] ?? createdAt),
  };
}

export interface ConvoyPayload {
  name: string;
  place: string;
  date: string;
  notes: string;
}

/** `2026-08-27`, in local time — `toISOString()` would shift the day. */
export function todayIso(): string {
  const now = new Date();
  const month = `${now.getMonth() + 1}`.padStart(2, '0');
  const day = `${now.getDate()}`.padStart(2, '0');
  return `${now.getFullYear()}-${month}-${day}`;
}

@Injectable({ providedIn: 'root' })
export class ConvoysStore {
  private readonly collection = new Collection<Convoy>('convoys', normalizeConvoy);
  private readonly activeId = new Stored<string | null>('activeConvoy', null);

  readonly all = this.collection.rows;
  readonly changes$ = this.collection.changes$;

  /** Newest convoy first — the one being worked on is almost always on top. */
  readonly sorted = computed(() =>
    [...this.all()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0)),
  );

  readonly open = computed(() => this.sorted().filter((convoy) => !convoy.closed));

  /**
   * The convoy every scoped screen reads.
   *
   * It falls back to the newest one rather than to null when the stored id has
   * gone (deleted here, or on another device before a restore), so a stale
   * pointer never leaves the app looking empty.
   */
  readonly active = computed<Convoy | null>(() => {
    const rows = this.sorted();
    if (!rows.length) return null;
    const stored = this.activeId.value();
    return rows.find((convoy) => convoy.id === stored) ?? rows[0];
  });

  readonly activeIdValue = computed(() => this.active()?.id ?? null);

  /**
   * The active convoy's id as a stream.
   *
   * The list screens hand `provideDataTable` an observable, and a table scoped
   * to "the current convoy" has to re-run when that changes — switching convoy
   * in the header must repaint the patient list behind it.
   */
  readonly activeId$ = toObservable(this.activeIdValue);

  byId(id: string): Convoy | undefined {
    return this.collection.byId(id);
  }

  setActive(id: string): void {
    this.activeId.set(id);
  }

  create(payload: ConvoyPayload, activate = true): Convoy {
    const now = nowIso();
    const convoy = this.collection.insert({
      id: newId(),
      name: payload.name.trim(),
      place: payload.place.trim(),
      date: payload.date || todayIso(),
      notes: payload.notes.trim(),
      closed: false,
      createdAt: now,
      updatedAt: now,
    });
    if (activate) this.setActive(convoy.id);
    return convoy;
  }

  update(id: string, payload: ConvoyPayload): Convoy | undefined {
    return this.collection.update(id, {
      name: payload.name.trim(),
      place: payload.place.trim(),
      date: payload.date,
      notes: payload.notes.trim(),
      updatedAt: nowIso(),
    });
  }

  setClosed(id: string, closed: boolean): void {
    this.collection.update(id, { closed, updatedAt: nowIso() });
  }

  remove(id: string): void {
    this.collection.remove(id);
    if (this.activeId.value() === id) this.activeId.set(this.sorted()[0]?.id ?? null);
  }

  replaceAll(convoys: readonly Convoy[]): void {
    this.collection.replaceAll(convoys);
    const stored = this.activeId.value();
    if (!convoys.some((convoy) => convoy.id === stored)) {
      this.activeId.set(convoys[0]?.id ?? null);
    }
  }

  /**
   * First run has no convoy, and asking someone to create one before they can
   * register anybody is friction the previous app did not have. One named
   * after today is opened instead, and can be renamed from settings.
   */
  ensureOne(defaultName: string): Convoy {
    const existing = this.active();
    if (existing) return existing;
    return this.create({ name: defaultName, place: '', date: todayIso(), notes: '' });
  }
}

/** Convenience for components that only need the active convoy's id. */
export function injectActiveConvoyId(): () => string | null {
  const store = inject(ConvoysStore);
  return () => store.activeIdValue();
}
