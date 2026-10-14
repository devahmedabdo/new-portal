/** Body measurements, one record per day — and the weight the targets follow. */
import { Injectable, computed, inject } from '@angular/core';

import { Collection, newId, nowIso } from '../local-db';
import { Measurement, MeasurementField } from '../models';
import { ProfileStore } from './profile.store';

export const MEASUREMENT_FIELDS: readonly { key: MeasurementField; unit: 'kg' | 'pct' | 'cm' }[] = [
  { key: 'weightKg', unit: 'kg' },
  { key: 'bodyFatPct', unit: 'pct' },
  { key: 'waistCm', unit: 'cm' },
  { key: 'chestCm', unit: 'cm' },
  { key: 'armCm', unit: 'cm' },
  { key: 'hipsCm', unit: 'cm' },
  { key: 'thighCm', unit: 'cm' },
];

export type MeasurementValues = Record<MeasurementField, number | null> & { note: string };

const positive = (n: number | null | undefined): number | null =>
  typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null;

@Injectable({ providedIn: 'root' })
export class MeasurementsStore {
  private readonly rows = new Collection<Measurement>('measurements');
  private readonly profile = inject(ProfileStore);

  /** Newest day first. */
  readonly all = computed(() => [...this.rows.rows()].sort((a, b) => b.date.localeCompare(a.date)));

  /** Every weighed day, newest first. */
  readonly weights = computed(() => this.all().filter((m) => m.weightKg !== null));

  forDay(date: string): Measurement | undefined {
    return this.rows.rows().find((m) => m.date === date);
  }

  /**
   * Records a day's measurements, replacing that day's record. A day saved
   * with nothing in it is removed rather than kept empty.
   *
   * When it carries the most recent weight, the profile's weight follows it —
   * the targets are always worked out from what the scale said last.
   */
  save(date: string, values: MeasurementValues): Measurement | null {
    const clean = {
      weightKg: positive(values.weightKg),
      bodyFatPct: positive(values.bodyFatPct),
      waistCm: positive(values.waistCm),
      chestCm: positive(values.chestCm),
      armCm: positive(values.armCm),
      hipsCm: positive(values.hipsCm),
      thighCm: positive(values.thighCm),
      note: values.note.trim(),
    };
    const existing = this.forDay(date);
    const empty = MEASUREMENT_FIELDS.every(({ key }) => clean[key] === null) && !clean.note;

    if (empty) {
      if (existing) this.remove(existing.id);
      return null;
    }

    const now = nowIso();
    const saved = existing
      ? this.rows.update(existing.id, { ...clean, updatedAt: now })!
      : this.rows.insert({ ...clean, id: newId(), date, createdAt: now, updatedAt: now });

    this.syncProfileWeight();
    return saved;
  }

  remove(id: string): void {
    this.rows.remove(id);
    this.syncProfileWeight();
  }

  /** Records a weight on its own — what the profile form does when the weight is edited there. */
  recordWeight(date: string, weightKg: number): void {
    const existing = this.forDay(date);
    this.save(date, {
      weightKg,
      bodyFatPct: existing?.bodyFatPct ?? null,
      waistCm: existing?.waistCm ?? null,
      chestCm: existing?.chestCm ?? null,
      armCm: existing?.armCm ?? null,
      hipsCm: existing?.hipsCm ?? null,
      thighCm: existing?.thighCm ?? null,
      note: existing?.note ?? '',
    });
  }

  /** Brings the profile's weight to the latest weighing — after a save here, or a restore that brought measurements in. */
  syncProfileWeight(): void {
    const latest = this.weights()[0];
    if (latest?.weightKg && latest.weightKg !== this.profile.profile().weightKg) {
      this.profile.setWeight(latest.weightKg);
    }
  }
}
