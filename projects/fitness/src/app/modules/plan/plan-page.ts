import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { Btn, Icon } from '@space/ui';
import { map } from 'rxjs';

import { localDateKey } from '../../core/dates';
import { titleCase } from '../../core/exercises/exercise-filter';
import { ExerciseTermPipe } from '../../core/exercises/exercise-term.pipe';
import '../../core/locale';
import { PlannedExercise, Weekday, WorkoutSet } from '../../core/models';
import { PlanStore } from '../../core/stores/plan.store';
import { isComplete, weekdayOf, weekOrder } from '../../core/training/plan';
import { shareToken } from '../../core/training/plan-share';
import { Toaster } from '../../shared/toaster';
import { typedNumber } from '../../shared/typed-number';
import { ExercisePickerData, ExercisePickerModal } from '../today/exercise-picker-modal';
import { PlanImportData, PlanImportModal } from './plan-import-modal';
import { PlanShareModal } from './plan-share-modal';

/** Any Sunday — only its weekday is used, to name the days. */
const A_SUNDAY = new Date(2026, 0, 4);
const dayDate = (weekday: Weekday) => new Date(A_SUNDAY.getFullYear(), A_SUNDAY.getMonth(), A_SUNDAY.getDate() + weekday);

const asWeekday = (value: string | null, fallback: Weekday): Weekday => {
  const n = Number(value);
  return value !== null && Number.isInteger(n) && n >= 0 && n <= 6 ? (n as Weekday) : fallback;
};

/**
 * The weekly plan: for each weekday, the exercises and their sets.
 *
 * The sets are prescriptions — "60 kg × 10, three times, two reps in
 * reserve" — and they are exactly what "done" on Today writes into the log, so
 * they are edited here the way a log is: every figure saved as it is typed.
 * The chosen day lives in `?day=`, so a reload keeps it; it opens on today.
 *
 * The whole week can be sent to someone as a link, and one received opened
 * here (`#share=…`) — see `plan-share.ts`.
 */
@Component({
  selector: 'app-plan-page',
  imports: [TranslocoDirective, RouterLink, Btn, Icon, ExerciseTermPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <section class="flex items-start gap-2">
          <a
            routerLink="/"
            [queryParams]="{ tab_url: 'exercises' }"
            class="flex size-10 shrink-0 items-center justify-center rounded-xl text-ink-secondary hover:bg-panel-hover"
            [attr.aria-label]="t('fit.plan.back')"
          >
            <sa-icon icon="arrow-right" [size]="20"></sa-icon>
          </a>
          <div class="min-w-0 grow">
            <h1 class="text-xl font-bold text-ink">{{ t('fit.plan.title') }}</h1>
            <p class="text-sm text-ink-secondary">{{ t('fit.plan.subtitle') }}</p>
          </div>
        </section>

        <section class="flex flex-wrap gap-2">
          <sa-btn icon="share" [disabled]="!plan.all().length" (clicked)="share()">{{ t('fit.share.open') }}</sa-btn>
          <sa-btn icon="cloud-download" (clicked)="openImport()">{{ t('fit.import.open') }}</sa-btn>
        </section>

        <!-- THE WEEK -->
        <div class="grid grid-cols-7 gap-1.5" role="tablist" [attr.aria-label]="t('fit.plan.title')">
          @for (d of week(); track d.weekday) {
            <button
              type="button"
              role="tab"
              class="relative grid justify-items-center gap-1 rounded-2xl border px-0.5 py-2 transition-colors"
              [class]="
                d.weekday === day()
                  ? 'border-transparent bg-brand text-on-brand shadow-md shadow-brand/25'
                  : d.count
                    ? 'border-edge bg-panel text-ink'
                    : 'border-dashed border-edge bg-transparent text-ink-muted'
              "
              [attr.aria-selected]="d.weekday === day()"
              (click)="select(d.weekday)"
            >
              <span class="text-[11px] font-semibold leading-none">{{ d.short }}</span>
              <span class="tnum text-base font-extrabold leading-none">{{ d.count || '·' }}</span>
              @if (d.isToday) {
                <span class="absolute -bottom-1 size-1.5 rounded-full bg-brand" [attr.aria-label]="t('fit.today.title')"></span>
              }
            </button>
          }
        </div>

        <!-- THE CHOSEN DAY -->
        <section class="flex flex-wrap items-center gap-2">
          <div class="min-w-0 grow">
            <h2 class="text-base font-bold text-ink">
              {{ dayName() }}
              @if (day() === today) {
                <span class="ms-1 rounded-full bg-brand-light px-2 py-0.5 text-[11px] font-semibold text-brand">{{ t('fit.today.title') }}</span>
              }
            </h2>
            <p class="text-xs text-ink-secondary">
              @if (items().length) {
                {{ t('fit.plan.dayCount', { exercises: items().length, sets: setCount() }) }}
              } @else {
                {{ t('fit.plan.restDay') }}
              }
            </p>
          </div>
          @if (items().length) {
            <sa-btn icon="copy" [attr.aria-expanded]="copying()" (clicked)="copying.set(!copying())">{{ t('fit.plan.copyTo') }}</sa-btn>
          }
        </section>

        @if (copying() && items().length) {
          <div class="grid gap-2 rounded-2xl border border-edge bg-panel p-3">
            <p class="text-xs text-ink-secondary">{{ t('fit.plan.copyHint', { day: dayName() }) }}</p>
            <div class="flex flex-wrap gap-1.5">
              @for (d of week(); track d.weekday) {
                @if (d.weekday !== day()) {
                  <button
                    type="button"
                    class="rounded-full border border-edge px-3 py-1.5 text-xs font-semibold text-ink hover:border-brand hover:text-brand"
                    (click)="copyTo(d.weekday)"
                  >
                    {{ d.name }}
                  </button>
                }
              }
            </div>
          </div>
        }

        @for (item of items(); track item.id; let i = $index, first = $first, last = $last) {
          <article class="rounded-2xl border border-edge bg-panel p-4">
            <div class="flex items-start gap-2">
              <span class="tnum flex size-7 shrink-0 items-center justify-center rounded-lg bg-panel-secondary text-xs font-bold text-ink-secondary">
                {{ i + 1 }}
              </span>
              <a [routerLink]="['/exercises', item.exerciseId]" class="min-w-0 grow">
                <p class="truncate font-semibold text-ink" dir="ltr">{{ title(item.name) }}</p>
                <p class="truncate text-xs text-ink-secondary">{{ item.target | exerciseTerm }} · {{ item.equipment | exerciseTerm }}</p>
              </a>
              <div class="flex shrink-0 items-center">
                <button
                  type="button"
                  class="flex size-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-panel-hover disabled:opacity-30"
                  [disabled]="first"
                  [attr.aria-label]="t('fit.plan.moveUp')"
                  (click)="plan.move(item.id, -1)"
                >
                  <sa-icon icon="up" [size]="16"></sa-icon>
                </button>
                <button
                  type="button"
                  class="flex size-8 items-center justify-center rounded-lg text-ink-secondary hover:bg-panel-hover disabled:opacity-30"
                  [disabled]="last"
                  [attr.aria-label]="t('fit.plan.moveDown')"
                  (click)="plan.move(item.id, 1)"
                >
                  <sa-icon icon="down" [size]="16"></sa-icon>
                </button>
                <sa-btn icon="delete" variant="" color="error" [attr.aria-label]="t('common.delete')" (clicked)="remove(item)"></sa-btn>
              </div>
            </div>

            <div class="mt-3 grid gap-2">
              <div class="grid grid-cols-[2rem_1fr_1fr_3.25rem_2rem] items-center gap-2 text-[11px] text-ink-secondary">
                <span class="text-center">#</span>
                <span class="text-center">{{ t('fit.log.weight') }}</span>
                <span class="text-center">{{ t('fit.log.reps') }}</span>
                <button
                  type="button"
                  class="flex items-center justify-center gap-0.5 hover:text-brand"
                  [attr.aria-expanded]="rirHelp() === item.id"
                  (click)="rirHelp.set(rirHelp() === item.id ? null : item.id)"
                >
                  {{ t('fit.log.rir') }}
                  <sa-icon icon="circle-help" [size]="12"></sa-icon>
                </button>
                <span></span>
              </div>
              @if (rirHelp() === item.id) {
                <p class="rounded-xl bg-panel-secondary px-3 py-2 text-xs text-ink-secondary">{{ t('fit.plan.rirHelp') }}</p>
              }
              @for (set of item.sets; track $index; let s = $index) {
                <div class="grid grid-cols-[2rem_1fr_1fr_3.25rem_2rem] items-center gap-2">
                  <span class="tnum text-center text-sm font-medium text-ink-secondary">{{ s + 1 }}</span>
                  <input
                    class="fit-input"
                    type="number"
                    inputmode="decimal"
                    min="0"
                    [value]="set.weight ?? ''"
                    [placeholder]="t('fit.log.bodyweight')"
                    [attr.aria-label]="t('fit.log.weight') + ' ' + (s + 1)"
                    (input)="typed(item, s, 'weight', $any($event.target).value)"
                    (change)="left(item, s, 'weight', $any($event.target).value)"
                  />
                  <input
                    class="fit-input"
                    type="number"
                    inputmode="numeric"
                    min="0"
                    [value]="set.reps ?? ''"
                    placeholder="0"
                    [attr.aria-label]="t('fit.log.reps') + ' ' + (s + 1)"
                    (input)="typed(item, s, 'reps', $any($event.target).value)"
                    (change)="left(item, s, 'reps', $any($event.target).value)"
                  />
                  <input
                    class="fit-input"
                    type="number"
                    inputmode="numeric"
                    min="0"
                    max="10"
                    [value]="set.rir ?? ''"
                    placeholder="–"
                    [attr.aria-label]="t('fit.log.rir') + ' ' + (s + 1)"
                    (input)="typed(item, s, 'rir', $any($event.target).value)"
                    (change)="left(item, s, 'rir', $any($event.target).value)"
                  />
                  <button
                    type="button"
                    class="flex size-8 items-center justify-center rounded-lg text-ink-muted hover:bg-panel-hover hover:text-error-600 disabled:opacity-40"
                    [disabled]="item.sets.length === 1"
                    [attr.aria-label]="t('fit.log.removeSet')"
                    (click)="removeSet(item, s)"
                  >
                    <sa-icon icon="circle-minus" [size]="18"></sa-icon>
                  </button>
                </div>
              }
              <div class="flex flex-wrap items-center justify-between gap-2">
                <button type="button" class="text-sm font-medium text-brand" (click)="addSet(item)">+ {{ t('fit.log.addSet') }}</button>
                @if (!complete(item)) {
                  <span class="text-[11px] text-warning-700 dark:text-warning-300">{{ t('fit.plan.needsReps') }}</span>
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
            <span class="flex size-12 items-center justify-center rounded-2xl bg-panel text-ink-secondary">
              <sa-icon icon="calendar" [size]="26"></sa-icon>
            </span>
            <div>
              <p class="font-medium text-ink">{{ t('fit.plan.emptyTitle', { day: dayName() }) }}</p>
              <p class="text-sm text-ink-secondary">{{ t('fit.plan.emptyHint') }}</p>
            </div>
          </div>
        }

        <sa-btn class="justify-self-center" variant="primary" color="success" icon="plus" (clicked)="pick()">
          {{ t('fit.plan.add', { day: dayName() }) }}
        </sa-btn>
      </div>
    </ng-container>
  `,
})
export class PlanPage {
  protected readonly plan = inject(PlanStore);
  private readonly lang = inject(LangService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly toaster = inject(Toaster);

  protected readonly title = titleCase;
  protected readonly complete = isComplete;
  protected readonly today = weekdayOf(localDateKey());

  protected readonly day = toSignal(this.route.queryParamMap.pipe(map((params) => asWeekday(params.get('day'), this.today))), {
    initialValue: this.today,
  });
  protected readonly copying = signal(false);

  protected readonly items = computed(() => this.plan.forDay(this.day()));
  protected readonly setCount = computed(() => this.items().reduce((sum, item) => sum + item.sets.length, 0));

  protected readonly week = computed(() => {
    const locale = this.lang.lang();
    const all = this.plan.all();
    return weekOrder(locale).map((weekday) => ({
      weekday,
      name: formatDate(dayDate(weekday), 'EEEE', locale),
      // Arabic has no short weekday names; "الأربعاء" loses its article instead.
      short: locale === 'ar' ? formatDate(dayDate(weekday), 'EEEE', 'ar').replace(/^ال/, '') : formatDate(dayDate(weekday), 'EEE', locale),
      count: all.filter((item) => item.weekday === weekday).length,
      isToday: weekday === this.today,
    }));
  });

  protected readonly dayName = computed(() => formatDate(dayDate(this.day()), 'EEEE', this.lang.lang()));

  /** The entry whose RIR explanation is open — one card at a time. */
  protected readonly rirHelp = signal<string | null>(null);

  constructor() {
    // A shared plan arrives as `#share=<token>` (see plan-share.ts): offer it,
    // and take it out of the address so a reload does not offer it again.
    this.route.fragment.pipe(takeUntilDestroyed()).subscribe((fragment) => {
      const token = fragment ? shareToken(`#${fragment}`) : null;
      if (!token) return;
      void this.router.navigate([], { queryParamsHandling: 'preserve', replaceUrl: true });
      this.openImport(token);
    });
  }

  protected share(): void {
    this.modals.open(PlanShareModal, {}, 'top');
  }

  protected openImport(token: string | null = null): void {
    const data: PlanImportData = { token };
    this.modals.open(PlanImportModal, { data }, 'top');
  }

  protected select(weekday: Weekday): void {
    this.copying.set(false);
    void this.router.navigate([], { queryParams: { day: weekday }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected pick(): void {
    const data: ExercisePickerData = { planWeekday: this.day() };
    this.modals.open(ExercisePickerModal, { data }, 'top');
  }

  protected copyTo(target: Weekday): void {
    const run = () => {
      const count = this.plan.copyDay(this.day(), target);
      this.copying.set(false);
      this.toaster.success('fit.plan.copied', { count });
      this.select(target);
    };
    // Copying over a day that has its own plan replaces it — ask first.
    if (!this.plan.forDay(target).length) return run();
    void this.confirm.ask({
      titleKey: 'fit.plan.replaceTitle',
      messageKey: 'fit.plan.replaceMessage',
      color: 'warning',
      action: async () => run(),
    });
  }

  /** Saves a figure as soon as it is a whole number — see typedNumber for why not sooner. */
  protected typed(item: PlannedExercise, index: number, field: keyof WorkoutSet, raw: string): void {
    const value = typedNumber(raw);
    if (value !== undefined) this.setValue(item, index, field, value);
  }

  /** Leaving a field empty clears it: a set without weight is a body-weight set. */
  protected left(item: PlannedExercise, index: number, field: keyof WorkoutSet, raw: string): void {
    if (raw.trim() === '') this.setValue(item, index, field, null);
  }

  private setValue(item: PlannedExercise, index: number, field: keyof WorkoutSet, value: number | null): void {
    const current = this.plan.byId(item.id) ?? item;
    this.plan.setSets(
      item.id,
      current.sets.map((set, i) => (i === index ? { ...set, [field]: value } : set)),
    );
  }

  /** A new set starts as a copy of the one before — the usual next set. */
  protected addSet(item: PlannedExercise): void {
    const previous = item.sets[item.sets.length - 1] ?? { weight: null, reps: null };
    this.plan.setSets(item.id, [...item.sets, { ...previous }]);
  }

  protected removeSet(item: PlannedExercise, index: number): void {
    if (item.sets.length === 1) return;
    this.plan.setSets(
      item.id,
      item.sets.filter((_, i) => i !== index),
    );
  }

  protected remove(item: PlannedExercise): void {
    void this.confirm.ask({
      titleKey: 'fit.plan.deleteTitle',
      messageKey: 'fit.plan.deleteMessage',
      color: 'error',
      action: async () => {
        this.plan.remove(item.id);
        this.toaster.deleted('fit.plan.deleted');
      },
    });
  }
}
