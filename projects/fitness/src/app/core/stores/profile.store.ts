/** The user's body figures and goal, and the daily targets that follow from them. */
import { Injectable, computed } from '@angular/core';

import { Stored, nowIso } from '../local-db';
import { ActivityLevel, UserProfile } from '../models';
import { ACTIVITY_FACTORS, calculateBMI, calculateTargets } from '../nutrition/targets';
import { calculateWaterTarget } from '../nutrition/water';

export const DEFAULT_PROFILE: UserProfile = {
  name: '',
  weightKg: null,
  heightCm: null,
  age: null,
  gender: 'male',
  activity: 'moderate',
  goal: 'maintain',
  calorieOverride: null,
  proteinOverride: null,
  carbsOverride: null,
  fatOverride: null,
  waterOverride: null,
  updatedAt: '',
};

@Injectable({ providedIn: 'root' })
export class ProfileStore {
  private readonly stored = new Stored<UserProfile | null>('profile', null);

  /** Merged over the defaults, so a profile saved by an older version stays valid. */
  readonly profile = computed<UserProfile>(() => ({ ...DEFAULT_PROFILE, ...(this.stored.value() ?? {}) }));

  /** Weight, height and age are what every target needs. */
  readonly complete = computed(() => {
    const p = this.profile();
    return !!p.weightKg && !!p.heightCm && !!p.age;
  });

  readonly targets = computed(() => calculateTargets(this.profile()));
  /** Needs only the weight (or an override), so it is there before the rest of the profile is. */
  readonly waterTarget = computed(() => calculateWaterTarget(this.profile()));
  readonly bmi = computed(() => calculateBMI(this.profile().weightKg, this.profile().heightCm));

  /** The latest weighed-in figure — see MeasurementsStore, which keeps this in step. */
  setWeight(weightKg: number): void {
    this.stored.set({ ...this.profile(), weightKg, updatedAt: nowIso() });
  }

  /**
   * A profile brought back from a backup — merged over the defaults, with
   * anything that is not one of the app's own choices put back to the default,
   * and the figures checked as `save` checks typed ones.
   */
  restore(profile: Partial<Record<keyof UserProfile, unknown>>): void {
    const pick = <T>(value: unknown, allowed: readonly T[], fallback: T): T => (allowed.includes(value as T) ? (value as T) : fallback);
    const figure = (value: unknown) => (typeof value === 'number' ? value : null);
    this.save({
      name: typeof profile.name === 'string' ? profile.name : '',
      gender: pick(profile.gender, ['male', 'female'] as const, DEFAULT_PROFILE.gender),
      activity: pick(profile.activity, Object.keys(ACTIVITY_FACTORS) as ActivityLevel[], DEFAULT_PROFILE.activity),
      goal: pick(profile.goal, ['lose', 'maintain', 'gain', 'muscle'] as const, DEFAULT_PROFILE.goal),
      weightKg: figure(profile.weightKg),
      heightCm: figure(profile.heightCm),
      age: figure(profile.age),
      calorieOverride: figure(profile.calorieOverride),
      proteinOverride: figure(profile.proteinOverride),
      carbsOverride: figure(profile.carbsOverride),
      fatOverride: figure(profile.fatOverride),
      waterOverride: figure(profile.waterOverride),
    });
  }

  save(profile: Omit<UserProfile, 'updatedAt'>): void {
    const positive = (n: number | null | undefined) => (typeof n === 'number' && Number.isFinite(n) && n > 0 ? n : null);
    this.stored.set({
      ...profile,
      name: profile.name.trim(),
      weightKg: positive(profile.weightKg),
      heightCm: positive(profile.heightCm),
      age: positive(profile.age),
      calorieOverride: positive(profile.calorieOverride),
      proteinOverride: positive(profile.proteinOverride),
      carbsOverride: positive(profile.carbsOverride),
      fatOverride: positive(profile.fatOverride),
      waterOverride: positive(profile.waterOverride),
      updatedAt: nowIso(),
    });
  }
}
