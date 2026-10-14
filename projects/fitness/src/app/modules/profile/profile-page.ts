import { DecimalPipe, PercentPipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalService } from '@space/ui-modal';
import { Btn, Card, Icon, Option, SaControl, Select } from '@space/ui';

import { AI_KEY_URL, AiNutritionService } from '../../core/ai/ai-nutrition.service';
import { backupFileName, readBackup } from '../../core/backup/backup';
import { BackupService } from '../../core/backup/backup.service';
import { ActivityLevel, Gender, Goal, UserProfile } from '../../core/models';
import { ACTIVITY_FACTORS, MIN_DAILY_CALORIES, calculateBMI, calculateTargets } from '../../core/nutrition/targets';
import { calculateWaterTarget } from '../../core/nutrition/water';
import { localDateKey } from '../../core/dates';
import { MeasurementsStore } from '../../core/stores/measurements.store';
import { ProfileStore } from '../../core/stores/profile.store';
import { downloadFile, readFileText } from '../../shared/files';
import { Toaster } from '../../shared/toaster';
import { RestoreModal } from './restore-modal';

type ProfileForm = Omit<UserProfile, 'updatedAt'>;

/**
 * Body figures, goal, and the targets they produce — with the working shown.
 *
 * The preview follows the form as it is typed, before anything is saved, so
 * "what happens if I choose 'build muscle'" is answered by looking rather than
 * by saving and going back to check.
 */
@Component({
  selector: 'app-profile-page',
  imports: [TranslocoDirective, ReactiveFormsModule, DecimalPipe, PercentPipe, Btn, Card, Icon, SaControl, Select, Option],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <div>
          <h1 class="text-xl font-bold text-ink">{{ t('fit.profile.title') }}</h1>
          <p class="text-sm text-ink-secondary">{{ t('fit.profile.description') }}</p>
        </div>

        <form [formGroup]="form" class="grid gap-4 lg:grid-cols-2" (ngSubmit)="save()">
          <sa-card [title]="t('fit.profile.body')" title_icon="user" color="primary">
            <div class="grid grid-cols-2 gap-4">
              <sa-control formControlName="name" class="col-span-2" [label]="t('fit.profile.name')"></sa-control>

              <sa-select formControlName="gender" [can_clear]="false" [label]="t('fit.profile.gender')">
                <sa-option value="male" [label]="t('fit.profile.male')"></sa-option>
                <sa-option value="female" [label]="t('fit.profile.female')"></sa-option>
              </sa-select>
              <sa-control formControlName="age" type="number" [min]="1" [required]="true" [label]="t('fit.profile.age')"></sa-control>

              <sa-control formControlName="heightCm" type="number" [min]="1" [required]="true" [label]="t('fit.profile.height')"></sa-control>
              <sa-control formControlName="weightKg" type="number" [min]="1" [required]="true" [label]="t('fit.profile.weight')"></sa-control>

              <sa-select formControlName="activity" class="col-span-2" [can_clear]="false" [label]="t('fit.profile.activity')">
                @for (level of activityLevels; track level) {
                  <sa-option [value]="level" [label]="t('fit.activity.' + level)"></sa-option>
                }
              </sa-select>

              <sa-select formControlName="goal" class="col-span-2" [can_clear]="false" [label]="t('fit.profile.goal')">
                @for (goal of goals; track goal) {
                  <sa-option [value]="goal" [label]="t('fit.goals.' + goal)"></sa-option>
                }
              </sa-select>
            </div>
          </sa-card>

          <div class="grid content-start gap-4">
            <sa-card [title]="t('fit.profile.targets')" title_icon="fire" color="warning">
              @if (preview(); as p) {
                <dl class="grid gap-2 text-sm">
                  <div class="flex justify-between gap-2">
                    <dt class="text-ink-secondary">{{ t('fit.profile.bmr') }}</dt>
                    <dd class="tnum text-ink">{{ p.calories.bmr | number }} {{ t('fit.units.kcal') }}</dd>
                  </div>
                  <div class="flex justify-between gap-2">
                    <dt class="text-ink-secondary">{{ t('fit.profile.maintenance', { factor: p.calories.activityFactor }) }}</dt>
                    <dd class="tnum text-ink">{{ p.calories.maintenance | number }} {{ t('fit.units.kcal') }}</dd>
                  </div>
                  <div class="flex justify-between gap-2">
                    <dt class="text-ink-secondary">{{ t('fit.profile.goalAdjustment') }}</dt>
                    <dd class="tnum text-ink" dir="ltr">{{ p.calories.adjustment > 0 ? '+' : '' }}{{ p.calories.adjustment | number }}</dd>
                  </div>
                </dl>

                <div class="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                  <div class="rounded-xl bg-panel-secondary p-3 text-center">
                    <p class="tnum text-lg font-bold text-ink">{{ p.calories.value | number }}</p>
                    <p class="text-[11px] text-ink-secondary">{{ t('fit.units.kcal') }} · {{ t('fit.profile.max') }}</p>
                  </div>
                  <div class="rounded-xl bg-panel-secondary p-3 text-center">
                    <p class="tnum text-lg font-bold text-ink">{{ p.protein.value | number }}</p>
                    <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.protein') }} · {{ t('fit.profile.min') }}</p>
                  </div>
                  <div class="rounded-xl bg-panel-secondary p-3 text-center">
                    <p class="tnum text-lg font-bold text-ink">{{ p.carbs.value | number }}</p>
                    <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.carbs') }} · {{ t('fit.profile.max') }}</p>
                  </div>
                  <div class="rounded-xl bg-panel-secondary p-3 text-center">
                    <p class="tnum text-lg font-bold text-ink">{{ p.fat.value | number }}</p>
                    <p class="text-[11px] text-ink-secondary">{{ t('fit.macros.fat') }} · {{ t('fit.profile.max') }}</p>
                  </div>
                </div>

                <ul class="mt-3 grid gap-1 text-xs text-ink-secondary">
                  <li>{{ t('fit.profile.proteinRule', { perKg: p.protein.perKg }) }}</li>
                  <li>{{ t('fit.profile.fatRule', { share: (p.fat.share | percent) }) }}</li>
                  <li>{{ t('fit.profile.carbsRule') }}</li>
                  @if (p.calories.floored) {
                    <li>{{ t('fit.profile.floored', { min: minCalories }) }}</li>
                  }
                  @if (bmi(); as value) {
                    <li>{{ t('fit.profile.bmi', { bmi: value }) }}</li>
                  }
                </ul>
              } @else {
                <p class="text-sm text-ink-secondary">{{ t('fit.profile.needBody') }}</p>
              }

              <!-- Outside the @if: water needs the weight alone, not the whole profile. -->
              @if (waterPreview(); as w) {
                <div class="mt-4 flex items-center gap-3 rounded-xl bg-sky-50 p-3 dark:bg-sky-950">
                  <sa-icon class="shrink-0 text-sky-500" icon="water" [size]="22"></sa-icon>
                  <div class="min-w-0 grow">
                    <p class="tnum text-lg font-bold text-ink">
                      {{ w.value / 1000 | number: '1.0-2' }}
                      <span class="text-xs font-normal text-ink-secondary">{{ t('fit.units.l') }}</span>
                    </p>
                    <p class="text-[11px] text-ink-secondary">{{ t('fit.water.title') }} · {{ t('fit.profile.min') }}</p>
                  </div>
                  @if (!w.overridden) {
                    <p class="text-end text-[11px] text-ink-secondary">{{ t('fit.profile.waterRule', { perKg: w.perKg }) }}</p>
                  }
                </div>
              }
            </sa-card>

            <sa-card [title]="t('fit.profile.overrides')" title_icon="sliders-horizontal" color="neutral">
              <p class="-mt-1 mb-3 text-xs text-ink-secondary">{{ t('fit.profile.overridesHint') }}</p>
              <div class="grid grid-cols-2 gap-4">
                <sa-control formControlName="calorieOverride" type="number" [min]="0" [label]="t('fit.macros.calories')"></sa-control>
                <sa-control formControlName="proteinOverride" type="number" [min]="0" [label]="t('fit.macros.protein')"></sa-control>
                <sa-control formControlName="carbsOverride" type="number" [min]="0" [label]="t('fit.macros.carbs')"></sa-control>
                <sa-control formControlName="fatOverride" type="number" [min]="0" [label]="t('fit.macros.fat')"></sa-control>
                <sa-control formControlName="waterOverride" type="number" [min]="0" [label]="t('fit.profile.waterOverride')"></sa-control>
              </div>
            </sa-card>
          </div>

          <div class="flex justify-end lg:col-span-2">
            <sa-btn type="submit" variant="primary" color="success" icon="circle-check">{{ t('common.save') }}</sa-btn>
          </div>
        </form>

        <!-- Outside the profile form: the key is a device setting, not a body figure. -->
        <sa-card [title]="t('fit.ai.title')" title_icon="sparkles" color="secondary">
          <p class="-mt-1 mb-3 text-sm text-ink-secondary">{{ t('fit.ai.description') }}</p>
          @if (ai.hasKey()) {
            <div class="flex flex-wrap items-center gap-3">
              <p class="text-sm text-ink">{{ t('fit.ai.keyStatus', { hint: ai.keyHint() }) }}</p>
              <sa-btn icon="delete" color="error" (clicked)="removeKey()">{{ t('fit.ai.removeKey') }}</sa-btn>
            </div>
          } @else {
            <div class="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
              <sa-control type="password" [formControl]="keyControl" [label]="t('fit.ai.keyLabel')"></sa-control>
              <sa-btn variant="primary" color="success" icon="circle-check" [disabled]="!keyControl.value.trim()" (clicked)="saveKey()">
                {{ t('fit.ai.saveKey') }}
              </sa-btn>
            </div>
            <a class="mt-2 inline-block text-sm font-medium text-brand" [href]="keyUrl" target="_blank" rel="noopener noreferrer">
              {{ t('fit.ai.getKey') }}
            </a>
          }
          <p class="mt-3 text-xs text-ink-muted">{{ t('fit.ai.keyNote') }}</p>
        </sa-card>

        <!-- Everything lives on this device, so moving to another one is a file. -->
        <sa-card [title]="t('fit.backup.title')" title_icon="storage" color="neutral">
          <p class="-mt-1 mb-3 text-sm text-ink-secondary">{{ t('fit.backup.description') }}</p>
          <div class="flex flex-wrap gap-2">
            <sa-btn variant="primary" color="success" icon="cloud-download" (clicked)="exportData()">{{ t('fit.backup.export') }}</sa-btn>
            <sa-btn icon="cloud-upload" (clicked)="backupFile.click()">{{ t('fit.backup.import') }}</sa-btn>
            <input #backupFile class="hidden" type="file" accept="application/json,.json" (change)="importData(backupFile)" />
          </div>
          <p class="mt-3 text-xs text-ink-muted">{{ t('fit.backup.keyNote') }}</p>
        </sa-card>

        <p class="text-center text-xs text-ink-muted">{{ t('fit.profile.localNote') }}</p>
      </div>
    </ng-container>
  `,
})
export class ProfilePage {
  private readonly store = inject(ProfileStore);
  private readonly measurements = inject(MeasurementsStore);
  private readonly toaster = inject(Toaster);
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly backup = inject(BackupService);
  private readonly modals = inject(ModalService);
  protected readonly ai = inject(AiNutritionService);
  protected readonly keyUrl = AI_KEY_URL;
  protected readonly keyControl = new FormControl('', { nonNullable: true });

  protected readonly activityLevels = Object.keys(ACTIVITY_FACTORS) as ActivityLevel[];
  protected readonly goals: readonly Goal[] = ['lose', 'maintain', 'gain', 'muscle'];
  protected readonly minCalories = MIN_DAILY_CALORIES;

  protected readonly form = this.fb.group({
    name: this.fb.control(''),
    gender: this.fb.control<Gender>('male'),
    age: this.fb.control<number | null>(null, [Validators.required, Validators.min(1)]),
    heightCm: this.fb.control<number | null>(null, [Validators.required, Validators.min(1)]),
    weightKg: this.fb.control<number | null>(null, [Validators.required, Validators.min(1)]),
    activity: this.fb.control<ActivityLevel>('moderate'),
    goal: this.fb.control<Goal>('maintain'),
    calorieOverride: this.fb.control<number | null>(null),
    proteinOverride: this.fb.control<number | null>(null),
    carbsOverride: this.fb.control<number | null>(null),
    fatOverride: this.fb.control<number | null>(null),
    /** Litres. */
    waterOverride: this.fb.control<number | null>(null),
  });

  private readonly value = toSignal(this.form.valueChanges, { initialValue: this.form.getRawValue() });

  /** The targets as they WOULD be with what is on screen now. */
  protected readonly preview = computed(() => {
    this.value();
    return calculateTargets(this.toProfile());
  });
  protected readonly waterPreview = computed(() => {
    this.value();
    return calculateWaterTarget(this.toProfile());
  });
  protected readonly bmi = computed(() => {
    this.value();
    const raw = this.form.getRawValue();
    return calculateBMI(num(raw.weightKg), num(raw.heightCm));
  });

  constructor() {
    this.resetForm();
  }

  private resetForm(): void {
    const { updatedAt: _ignored, ...profile } = this.store.profile();
    this.form.reset({ ...profile, waterOverride: profile.waterOverride ?? null });
  }

  protected exportData(): void {
    downloadFile(backupFileName(localDateKey()), JSON.stringify(this.backup.create()), 'application/json');
    this.toaster.success('fit.backup.exported');
  }

  protected async importData(input: HTMLInputElement): Promise<void> {
    const file = input.files?.[0];
    // Cleared, so choosing the same file again still fires `change`.
    input.value = '';
    if (!file) return;
    const backup = readBackup(await readFileText(file));
    if (typeof backup === 'string') {
      this.toaster.error(`fit.backup.problems.${backup}`);
      return;
    }
    // A restore may bring a profile: the form shows it, not what was on screen before.
    this.modals
      .open(RestoreModal, { data: backup }, 'top')
      .closed.subscribe((restored) => restored && this.resetForm());
  }

  protected save(): void {
    this.form.markAllAsTouched();
    const profile = this.toProfile();
    const previousWeight = this.store.profile().weightKg;
    this.store.save(profile);
    // A new weight typed here is a weighing too: it goes into today's measurements.
    if (profile.weightKg && profile.weightKg !== previousWeight) {
      this.measurements.recordWeight(localDateKey(), profile.weightKg);
    }
    this.toaster.success('fit.profile.saved');
  }

  protected saveKey(): void {
    const key = this.keyControl.value.trim();
    if (!key) return;
    this.ai.saveKey(key);
    this.keyControl.reset('');
    this.toaster.success('fit.ai.keySaved');
  }

  protected removeKey(): void {
    this.ai.clearKey();
    this.toaster.success('fit.ai.keyRemoved');
  }

  private toProfile(): ProfileForm & { updatedAt: string } {
    const raw = this.form.getRawValue();
    return {
      ...raw,
      age: num(raw.age),
      heightCm: num(raw.heightCm),
      weightKg: num(raw.weightKg),
      calorieOverride: num(raw.calorieOverride),
      proteinOverride: num(raw.proteinOverride),
      carbsOverride: num(raw.carbsOverride),
      fatOverride: num(raw.fatOverride),
      waterOverride: num(raw.waterOverride),
      updatedAt: '',
    };
  }
}

/** A control's value as a positive number, or null — number inputs hand back strings and ''. */
function num(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return value === null || value === '' || !Number.isFinite(n) || n <= 0 ? null : n;
}
