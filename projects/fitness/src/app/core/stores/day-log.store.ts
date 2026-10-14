/** The water drunk and the walk taken each day — one small record per day. */
import { Injectable, computed, inject } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { DayLog } from '../models';
import { waterStatus } from '../nutrition/water';
import { ProfileStore } from './profile.store';

export type WalkField = 'walkKm' | 'walkMinutes';

const positive = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;

@Injectable({ providedIn: 'root' })
export class DayLogStore {
  private readonly rows = new Collection<DayLog>('dayLogs');
  private readonly profile = inject(ProfileStore);

  readonly all = this.rows.rows;

  forDay(date: string): DayLog | undefined {
    return this.all().find((log) => log.date === date);
  }

  /** ml drunk on `date`. */
  waterFor(date: string): number {
    return this.forDay(date)?.waterMl ?? 0;
  }

  /** The day's water against the target — what the Today chart draws. */
  water(date: () => string) {
    return computed(() => waterStatus(this.waterFor(date()), this.profile.waterTarget()));
  }

  /** Adds a glass — or, with a negative amount, takes one back. Never below zero. */
  addWater(date: string, ml: number): void {
    this.write(date, { waterMl: Math.max(0, Math.round(this.waterFor(date) + ml)) });
  }

  /** One figure of the day's walk; null clears it. */
  setWalk(date: string, field: WalkField, value: number | null): void {
    this.write(date, { [field]: value });
  }

  /**
   * Merges a change into the day's record. A day left with no water and no
   * walk is removed rather than kept as a row of zeros — the same rule the
   * measurements follow.
   */
  private write(date: string, patch: Partial<Pick<DayLog, 'waterMl' | WalkField>>): void {
    const existing = this.forDay(date);
    const next = { waterMl: existing?.waterMl ?? 0, walkKm: existing?.walkKm ?? null, walkMinutes: existing?.walkMinutes ?? null, ...patch };
    const clean = { waterMl: positive(next.waterMl) ?? 0, walkKm: positive(next.walkKm), walkMinutes: positive(next.walkMinutes) };

    if (!clean.waterMl && clean.walkKm === null && clean.walkMinutes === null) {
      if (existing) this.rows.remove(existing.id);
      return;
    }

    const now = nowIso();
    if (existing) this.rows.update(existing.id, { ...clean, updatedAt: now });
    else this.rows.insert({ ...clean, id: newId(), date, createdAt: now, updatedAt: now });
  }
}
