import { DecimalPipe, formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, Icon } from '@space/ui';

import { parseDateKey } from '../../core/dates';
import { ExerciseCatalog } from '../../core/exercises/exercise-catalog';
import { titleCase } from '../../core/exercises/exercise-filter';
import { ExerciseTermPipe } from '../../core/exercises/exercise-term.pipe';
import '../../core/locale';
import { ExerciseLog, WorkoutSet } from '../../core/models';
import { DayLogStore, WalkField } from '../../core/stores/day-log.store';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { describeSets, exerciseProgress, walkingSpeed } from '../../core/training/training';
import { ChartLabel, LineChart, LineSeries } from '../../shared/line-chart/line-chart';
import { Toaster } from '../../shared/toaster';
import { typedNumber } from '../../shared/typed-number';

/** What one exercise card's progress section draws. */
interface ProgressView {
  measure: 'weight' | 'reps';
  /** Translated: "كجم", "عدّة". */
  unit: string;
  digits: string;
  minSpan: number;
  /** First logged day against the last, in words; null with fewer than two. */
  change: { direction: 'up' | 'down' | 'same'; amount: number; since: string } | null;
  chart: { series: LineSeries[]; labels: ChartLabel[] } | null;
}
import { DayPlan } from './day-plan';
import { ExercisePickerData, ExercisePickerModal } from './exercise-picker-modal';

/**
 * The exercises done on a day, set by set — and the day's walk above them.
 *
 * Every edit is saved as it is typed — there is no save button to forget
 * between sets — and each exercise shows what was lifted last time, because
 * that is the number the next set is chosen against.
 */
@Component({
  selector: 'app-day-exercises',
  imports: [TranslocoDirective, RouterLink, DecimalPipe, Btn, Icon, ExerciseTermPipe, DayPlan, LineChart],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <div *transloco="let t" class="grid gap-4">
      <!-- THE WALK: a day's figure, not a set — the distance, the time, or both. -->
      <section class="rounded-2xl border border-edge bg-panel p-4">
        <div class="flex items-center gap-3">
          <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-info-50 text-info-600 dark:bg-info-950 dark:text-info-300">
            <sa-icon icon="walking" [size]="22"></sa-icon>
          </span>
          <div class="min-w-0 grow">
            <p class="font-semibold text-ink">{{ t('fit.walk.title') }}</p>
            <p class="text-xs text-ink-secondary">
              @if (walkSpeed(); as speed) {
                {{ t('fit.walk.speed', { speed: (speed | number: '1.0-1') }) }}
              } @else {
                {{ t('fit.walk.hint') }}
              }
            </p>
          </div>
        </div>
        <div class="mt-3 grid grid-cols-2 gap-2">
          <label class="grid gap-1 text-center text-[11px] text-ink-secondary">
            {{ t('fit.walk.distance') }}
            <input
              class="fit-input"
              type="number"
              inputmode="decimal"
              min="0"
              placeholder="0"
              [value]="walk()?.walkKm ?? ''"
              (input)="walkTyped('walkKm', $any($event.target).value)"
              (change)="walkLeft('walkKm', $any($event.target).value)"
            />
          </label>
          <label class="grid gap-1 text-center text-[11px] text-ink-secondary">
            {{ t('fit.walk.duration') }}
            <input
              class="fit-input"
              type="number"
              inputmode="numeric"
              min="0"
              placeholder="0"
              [value]="walk()?.walkMinutes ?? ''"
              (input)="walkTyped('walkMinutes', $any($event.target).value)"
              (change)="walkLeft('walkMinutes', $any($event.target).value)"
            />
          </label>
        </div>
      </section>

      <!-- The weekday's plan: "done" logs its sets into the list below. -->
      <app-day-plan [date]="date()"></app-day-plan>

      @if (logs().length) {
        <section class="grid grid-cols-3 gap-2 text-center">
          <div class="rounded-2xl border border-edge bg-panel p-3">
            <p class="tnum text-xl font-bold text-ink">{{ summary().exercises }}</p>
            <p class="text-[11px] text-ink-secondary">{{ t('fit.log.exercisesCount') }}</p>
          </div>
          <div class="rounded-2xl border border-edge bg-panel p-3">
            <p class="tnum text-xl font-bold text-ink">{{ summary().sets }}</p>
            <p class="text-[11px] text-ink-secondary">{{ t('fit.log.setsCount') }}</p>
          </div>
          <div class="rounded-2xl border border-edge bg-panel p-3">
            <p class="tnum text-xl font-bold text-ink">{{ summary().volume | number }}</p>
            <p class="text-[11px] text-ink-secondary">{{ t('fit.log.volume') }}</p>
          </div>
        </section>
      }

      <div class="flex items-center justify-between gap-2">
        <h2 class="text-base font-semibold text-ink">{{ t('fit.tabs.exercises') }}</h2>
        <sa-btn variant="semi-primary" color="success" icon="plus" (clicked)="pick()">{{ t('fit.log.add') }}</sa-btn>
      </div>

      @for (log of logs(); track log.id) {
        <article class="rounded-2xl border border-edge bg-panel p-4">
          <div class="flex items-center gap-3">
            <a [routerLink]="['/exercises', log.exerciseId]" class="flex min-w-0 grow items-center gap-3">
              @if (log.image; as image) {
                <img
                  class="size-14 shrink-0 rounded-xl bg-white object-contain"
                  [src]="catalog.imageUrl({ image })"
                  alt=""
                  width="56"
                  height="56"
                  loading="lazy"
                />
              } @else {
                <span class="flex size-14 shrink-0 items-center justify-center rounded-xl bg-panel-secondary text-ink-muted">
                  <sa-icon icon="dumbbell" [size]="24"></sa-icon>
                </span>
              }
              <span class="min-w-0">
                <span class="block truncate font-semibold text-ink" dir="ltr">{{ title(log.name) }}</span>
                <span class="block truncate text-xs text-ink-secondary">{{ log.target | exerciseTerm }} · {{ log.equipment | exerciseTerm }}</span>
              </span>
            </a>
            <a
              [routerLink]="['/exercises', log.exerciseId]"
              class="flex size-9 shrink-0 items-center justify-center rounded-lg text-ink-secondary hover:bg-panel-hover hover:text-brand"
              [attr.aria-label]="t('fit.log.details')"
              [attr.title]="t('fit.log.details')"
            >
              <sa-icon icon="link" [size]="18"></sa-icon>
            </a>
            <sa-btn icon="delete" variant="" color="error" [attr.aria-label]="t('common.delete')" (clicked)="remove(log)"></sa-btn>
          </div>

          @if (lastTime(log); as last) {
            <p class="mt-1 text-xs text-ink-secondary">
              {{ t('fit.log.lastTime') }} <span class="tnum font-medium text-ink" dir="ltr">{{ last }}</span>
            </p>
          }

          <div class="mt-3 grid gap-2">
            <div class="grid grid-cols-[2rem_1fr_1fr_3.25rem_2rem] items-center gap-2 text-[11px] text-ink-secondary">
              <span class="text-center">#</span>
              <span class="text-center">{{ t('fit.log.weight') }}</span>
              <span class="text-center">{{ t('fit.log.reps') }}</span>
              <!-- A tap explains it: a hover title is no use on a phone. -->
              <button
                type="button"
                class="flex items-center justify-center gap-0.5 hover:text-brand"
                [attr.aria-expanded]="rirHelp() === log.id"
                (click)="rirHelp.set(rirHelp() === log.id ? null : log.id)"
              >
                {{ t('fit.log.rir') }}
                <sa-icon icon="circle-help" [size]="12"></sa-icon>
              </button>
              <span></span>
            </div>
            @if (rirHelp() === log.id) {
              <p class="rounded-xl bg-panel-secondary px-3 py-2 text-xs text-ink-secondary">{{ t('fit.log.rirHelp') }}</p>
            }
            @for (set of log.sets; track $index; let i = $index) {
              <div class="grid grid-cols-[2rem_1fr_1fr_3.25rem_2rem] items-center gap-2">
                <span class="tnum text-center text-sm font-medium text-ink-secondary">{{ i + 1 }}</span>
                <input
                  class="fit-input"
                  type="number"
                  inputmode="decimal"
                  min="0"
                  [value]="set.weight ?? ''"
                  [placeholder]="t('fit.log.bodyweight')"
                  [attr.aria-label]="t('fit.log.weight') + ' ' + (i + 1)"
                  (input)="typed(log, i, 'weight', $any($event.target).value)"
                  (change)="left(log, i, 'weight', $any($event.target).value)"
                />
                <input
                  class="fit-input"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  [value]="set.reps ?? ''"
                  placeholder="0"
                  [attr.aria-label]="t('fit.log.reps') + ' ' + (i + 1)"
                  (input)="typed(log, i, 'reps', $any($event.target).value)"
                  (change)="left(log, i, 'reps', $any($event.target).value)"
                />
                <input
                  class="fit-input"
                  type="number"
                  inputmode="numeric"
                  min="0"
                  max="10"
                  [value]="set.rir ?? ''"
                  placeholder="–"
                  [attr.aria-label]="t('fit.log.rir') + ' ' + (i + 1)"
                  (input)="typed(log, i, 'rir', $any($event.target).value)"
                  (change)="left(log, i, 'rir', $any($event.target).value)"
                />
                <button
                  type="button"
                  class="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-panel-hover hover:text-error-600 disabled:opacity-40"
                  [disabled]="log.sets.length === 1"
                  [attr.aria-label]="t('fit.log.removeSet')"
                  (click)="removeSet(log, i)"
                >
                  <sa-icon icon="circle-minus" [size]="18"></sa-icon>
                </button>
              </div>
            }
            <button type="button" class="justify-self-start text-sm font-medium text-brand" (click)="addSet(log)">
              + {{ t('fit.log.addSet') }}
            </button>
          </div>

          <!-- PROGRESS: this exercise day by day, up to the day on screen — it moves as today's sets are typed. -->
          @if (progress().get(log.id); as p) {
            <section class="mt-4 grid gap-1 border-t border-edge pt-3">
              <div class="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <h3 class="text-xs font-semibold text-ink">{{ t('fit.progress.' + p.measure) }}</h3>
                @if (p.change; as c) {
                  <p class="tnum text-xs" [class]="c.direction === 'up' ? 'text-success-600 dark:text-success-400' : 'text-ink-secondary'">
                    {{ t('fit.progress.' + c.direction, { amount: (c.amount | number: p.digits), unit: p.unit, date: c.since }) }}
                  </p>
                }
              </div>
              @if (p.chart; as chart) {
                <app-line-chart
                  [series]="chart.series"
                  [labels]="chart.labels"
                  [unit]="p.unit"
                  [digits]="p.digits"
                  [zero]="false"
                  [minSpan]="p.minSpan"
                  [bridge]="true"
                  [height]="136"
                  [ariaLabel]="t('fit.progress.' + p.measure)"
                ></app-line-chart>
              } @else {
                <p class="text-xs text-ink-secondary">{{ t('fit.progress.first') }}</p>
              }
            </section>
          }
        </article>
      } @empty {
        <div class="grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
          <span class="flex size-12 items-center justify-center rounded-2xl bg-panel text-ink-secondary">
            <sa-icon icon="dumbbell" [size]="26"></sa-icon>
          </span>
          <div>
            <p class="font-medium text-ink">{{ t('fit.log.emptyTitle') }}</p>
            <p class="text-sm text-ink-secondary">{{ t('fit.log.emptyHint') }}</p>
          </div>
          <sa-btn variant="primary" color="success" icon="plus" (clicked)="pick()">{{ t('fit.log.add') }}</sa-btn>
        </div>
      }
    </div>
  `,
})
export class DayExercises {
  readonly date = input.required<string>();

  private readonly store = inject(ExerciseLogStore);
  private readonly dayLogs = inject(DayLogStore);
  protected readonly catalog = inject(ExerciseCatalog);
  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  protected readonly title = titleCase;
  /** The log whose RIR explanation is open — one card at a time. */
  protected readonly rirHelp = signal<string | null>(null);
  protected readonly logs = computed(() => this.store.forDay(this.date()));
  protected readonly summary = computed(() => this.store.summaryFor(this.date()));

  protected readonly walk = computed(() => this.dayLogs.forDay(this.date()));
  protected readonly walkSpeed = computed(() => walkingSpeed(this.walk()?.walkKm, this.walk()?.walkMinutes));

  /** The active bundle, read by the computed below so its labels are not raw keys on a cold start. */
  private readonly bundle = toSignal(this.transloco.selectTranslation(), { initialValue: null });

  /** Each log's progress section, by log id; absent while the exercise has no finished set at all. */
  protected readonly progress = computed(() => {
    this.bundle();
    const locale = this.lang.lang();
    const all = this.store.all();
    const views = new Map<string, ProgressView>();
    for (const log of this.logs()) {
      const view = this.progressView(all, log, locale);
      if (view) views.set(log.id, view);
    }
    return views;
  });

  constructor() {
    // A log written before pictures were copied onto logs — or one logged from
    // the plan — has none. Fetch the library once, write each picture onto its
    // log, and the day never needs the 8.7 MB file for it again.
    effect(() => {
      const missing = this.logs().filter((log) => !log.image);
      if (!missing.length) return;
      const status = this.catalog.status();
      if (status === 'idle') void this.catalog.load();
      // Loading, or failed offline: the placeholder stays, and no retry loop.
      if (status !== 'ready') return;
      for (const log of missing) {
        const image = this.catalog.getById(log.exerciseId)?.image;
        if (image) this.store.setImage(log.id, image);
      }
    });
  }

  private progressView(all: readonly ExerciseLog[], log: ExerciseLog, locale: string): ProgressView | null {
    const progress = exerciseProgress(all, log.exerciseId, this.date());
    if (!progress.dates.length) return null;

    const weight = progress.measure === 'weight';
    const logged = progress.values.flatMap((value, i) => (value === null ? [] : [{ value, date: progress.dates[i] }]));
    const [first, last] = [logged[0], logged[logged.length - 1]];
    const enough = logged.length >= 2;

    return {
      measure: progress.measure,
      unit: this.tr(weight ? 'fit.body.units.kg' : 'fit.progress.repsUnit'),
      digits: weight ? '1.0-1' : '1.0-0',
      // 2.5 kg on a 60 kg lift is progress, not a cliff: the y-axis never spans less than this.
      minSpan: weight ? 10 : 5,
      change: enough
        ? {
            direction: last.value > first.value ? 'up' : last.value < first.value ? 'down' : 'same',
            amount: Math.abs(last.value - first.value),
            since: formatDate(parseDateKey(first.date), 'd/M', locale),
          }
        : null,
      chart: enough
        ? {
            series: [{ key: log.exerciseId, label: this.tr('fit.progress.' + progress.measure), tone: 'primary', values: progress.values }],
            labels: progress.dates.map((key) => {
              const date = parseDateKey(key);
              return { short: formatDate(date, 'd/M', locale), long: formatDate(date, 'EEEE d MMMM', locale) };
            }),
          }
        : null,
    };
  }

  private tr(key: string): string {
    this.bundle();
    return this.transloco.translate(key);
  }

  /**
   * Saved as it is typed, like a set — except a bare 0, which is the start of
   * "0.5 km" rather than a walk of nothing, and waits for the field to be left.
   */
  protected walkTyped(field: WalkField, raw: string): void {
    const value = typedNumber(raw);
    if (value) this.dayLogs.setWalk(this.date(), field, value);
  }

  /** Leaving a field empty (or at 0) clears that half of the walk. */
  protected walkLeft(field: WalkField, raw: string): void {
    if (raw.trim() === '' || typedNumber(raw) === 0) this.dayLogs.setWalk(this.date(), field, null);
  }

  protected lastTime(log: ExerciseLog): string {
    const last = this.store.lastTime(log);
    return last ? describeSets(last.sets) : '';
  }

  pick(): void {
    const data: ExercisePickerData = { date: this.date() };
    this.modals.open(ExercisePickerModal, { data }, 'top');
  }

  /** Saves a figure as soon as it is a whole number — see typedNumber for why not sooner. */
  protected typed(log: ExerciseLog, index: number, field: keyof WorkoutSet, raw: string): void {
    const value = typedNumber(raw);
    if (value !== undefined) this.setValue(log, index, field, value);
  }

  /** Leaving a field empty clears it: a set without weight is a body-weight set. */
  protected left(log: ExerciseLog, index: number, field: keyof WorkoutSet, raw: string): void {
    if (raw.trim() === '') this.setValue(log, index, field, null);
  }

  private setValue(log: ExerciseLog, index: number, field: keyof WorkoutSet, value: number | null): void {
    const current = this.store.byId(log.id) ?? log;
    this.store.setSets(
      log.id,
      current.sets.map((set, i) => (i === index ? { ...set, [field]: value } : set)),
    );
  }

  /** A new set starts as a copy of the one before — the usual next set. */
  protected addSet(log: ExerciseLog): void {
    const previous = log.sets[log.sets.length - 1] ?? { weight: null, reps: null };
    this.store.setSets(log.id, [...log.sets, { ...previous }]);
  }

  protected removeSet(log: ExerciseLog, index: number): void {
    if (log.sets.length === 1) return;
    this.store.setSets(
      log.id,
      log.sets.filter((_, i) => i !== index),
    );
  }

  protected remove(log: ExerciseLog): void {
    void this.confirm.ask({
      titleKey: 'fit.log.deleteTitle',
      messageKey: 'fit.log.deleteMessage',
      color: 'error',
      action: async () => {
        this.store.remove(log.id);
        this.toaster.deleted('fit.log.deleted');
      },
    });
  }
}
