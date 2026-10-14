/** Backing up and restoring everything the user logged — see `backup.ts` for the file itself. */
import { Injectable, Type, inject } from '@angular/core';

import { CollectionRegistry } from '../local-db';
import { DayLogStore } from '../stores/day-log.store';
import { ExerciseLogStore } from '../stores/exercise-log.store';
import { FoodsStore } from '../stores/foods.store';
import { MealsStore } from '../stores/meals.store';
import { MeasurementsStore } from '../stores/measurements.store';
import { PlanStore } from '../stores/plan.store';
import { ProfileStore } from '../stores/profile.store';
import { BACKUP_COLLECTIONS, BackupCollection, BackupFile, ONE_PER_DAY, ReadBackup, createBackup } from './backup';

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly registry = inject(CollectionRegistry);
  private readonly profile = inject(ProfileStore);
  private readonly measurements = inject(MeasurementsStore);

  constructor() {
    // A store creates its collection when it is first injected, and a backup
    // made before the report or the plan was ever opened must not miss theirs.
    const stores: Type<unknown>[] = [MealsStore, ExerciseLogStore, MeasurementsStore, DayLogStore, PlanStore, FoodsStore];
    for (const store of stores) inject(store);
  }

  /** Everything on the device, as the file a backup is. */
  create(now: Date = new Date()): BackupFile {
    const collections = {} as Record<BackupCollection, readonly unknown[]>;
    for (const name of BACKUP_COLLECTIONS) collections[name] = this.registry.get(name)?.rows() ?? [];
    return createBackup(collections, this.profile.profile().updatedAt ? this.profile.profile() : null, now);
  }

  /**
   * Brings a backup in ON TOP of what is here: a row the backup also has is
   * replaced by the backup's, everything else stays — restoring never deletes.
   * Returns how many rows came in.
   */
  restore(backup: ReadBackup): number {
    if (backup.profile) this.profile.restore(backup.profile);
    let count = 0;
    for (const name of BACKUP_COLLECTIONS) {
      const byDate = ONE_PER_DAY.includes(name) ? (row: { id: string }) => String((row as { date?: unknown }).date) : undefined;
      count += this.registry.get(name)?.merge(backup.rows[name], byDate) ?? 0;
    }
    // The profile's weight is the latest weighing — which, merged, may be this device's and not the backup's.
    this.measurements.syncProfileWeight();
    return count;
  }
}
