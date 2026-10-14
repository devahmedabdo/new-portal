import { formatDate } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Btn, Icon } from '@space/ui';

import { parseDateKey } from '../../core/dates';
import { titleCase } from '../../core/exercises/exercise-filter';
import '../../core/locale';
import { PlannedExercise } from '../../core/models';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { PlanStore } from '../../core/stores/plan.store';
import { isComplete, matchPlan, weekdayOf } from '../../core/training/plan';
import { describeSets } from '../../core/training/training';
import { Toaster } from '../../shared/toaster';

/**
 * The day's part of the weekly plan, on the exercises tab — each planned
 * exercise with its sets and a "done" that logs them.
 *
 * "Done" writes the PLANNED sets into the day's log exactly (see
 * `ExerciseLogStore.logPlanned`), and the exercise then appears in the list
 * below, where a set that went differently is corrected. An entry counts as
 * done once the day has a log for it — including the same exercise added by
 * hand — so it is never offered twice; deleting that log makes it pending
 * again.
 *
 * An entry with a set missing its reps cannot be marked done: it would log a
 * set that counts for nothing, which is not what "precise" means.
 */
@Component({
  selector: 'app-day-plan',
  imports: [TranslocoDirective, RouterLink, Btn, Icon],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block' },
  template: `
    <section *transloco="let t" class="rounded-2xl border border-edge bg-panel p-4">
      <div class="flex items-center gap-3">
        <span class="flex size-10 shrink-0 items-center justify-center rounded-xl bg-success-50 text-success-600 dark:bg-success-950 dark:text-success-300">
          <sa-icon icon="calendar" [size]="22"></sa-icon>
        </span>
        <div class="min-w-0 grow">
          <p class="font-semibold text-ink">{{ t('fit.plan.todayTitle') }}</p>
          <p class="text-xs text-ink-secondary">
            {{ dayName() }}
            @if (items().length) {
              · {{ t('fit.plan.progress', { done: doneCount(), total: items().length }) }}
            }
          </p>
        </div>
        <a
          routerLink="/exercises/plan"
          [queryParams]="{ day: weekday() }"
          class="shrink-0 rounded-lg px-2 py-1 text-sm font-medium text-brand hover:bg-panel-hover"
        >
          {{ hasPlan() ? t('fit.plan.edit') : t('fit.plan.create') }}
        </a>
      </div>

      @if (!hasPlan()) {
        <p class="mt-3 text-sm text-ink-secondary">{{ t('fit.plan.intro') }}</p>
      } @else if (!items().length) {
        <p class="mt-3 text-sm text-ink-secondary">{{ t('fit.plan.restToday') }}</p>
      } @else {
        <div class="mt-3 h-1.5 overflow-hidden rounded-full bg-panel-active">
          <div class="h-full rounded-full bg-success-500 transition-[width] duration-500" [style.width.%]="(doneCount() * 100) / items().length"></div>
        </div>

        <ul class="mt-3 grid gap-2">
          @for (row of rows(); track row.item.id) {
            <li class="flex items-center gap-3 rounded-xl border p-2.5" [class]="row.done ? 'border-transparent bg-panel-secondary' : 'border-edge'">
              <span
                class="flex size-7 shrink-0 items-center justify-center rounded-full"
                [class]="row.done ? 'bg-success-500 text-white' : 'border-2 border-edge text-transparent'"
              >
                <sa-icon icon="check-mark" [size]="14"></sa-icon>
              </span>
              <div class="min-w-0 grow">
                <p class="truncate text-sm font-semibold" [class]="row.done ? 'text-ink-secondary line-through decoration-ink-muted/50' : 'text-ink'" dir="ltr">
                  {{ title(row.item.name) }}
                </p>
                @if (row.complete) {
                  <p class="tnum truncate text-xs text-ink-secondary" dir="ltr">{{ row.sets }}</p>
                } @else {
                  <p class="text-xs text-warning-700 dark:text-warning-300">{{ t('fit.plan.needsReps') }}</p>
                }
              </div>
              @if (row.done) {
                <span class="shrink-0 text-xs font-semibold text-success-600 dark:text-success-300">{{ t('fit.plan.logged') }}</span>
              } @else {
                <sa-btn variant="semi-primary" color="success" icon="check-mark" [disabled]="!row.complete" (clicked)="done(row.item)">
                  {{ t('fit.plan.done') }}
                </sa-btn>
              }
            </li>
          }
        </ul>

        @if (pending().length > 1) {
          <div class="mt-3 flex justify-center">
            <sa-btn variant="primary" color="success" icon="circle-check" (clicked)="doneAll()">
              {{ t('fit.plan.doneAll', { count: pending().length }) }}
            </sa-btn>
          </div>
        } @else if (doneCount() === items().length) {
          <p class="mt-3 text-center text-sm font-semibold text-success-600 dark:text-success-300">{{ t('fit.plan.allDone') }}</p>
        }
      }
    </section>
  `,
})
export class DayPlan {
  readonly date = input.required<string>();

  private readonly plan = inject(PlanStore);
  private readonly logs = inject(ExerciseLogStore);
  private readonly lang = inject(LangService);
  private readonly toaster = inject(Toaster);

  protected readonly title = titleCase;
  protected readonly weekday = computed(() => weekdayOf(this.date()));
  protected readonly dayName = computed(() => formatDate(parseDateKey(this.date()), 'EEEE', this.lang.lang()));
  protected readonly hasPlan = computed(() => this.plan.all().length > 0);
  protected readonly items = computed(() => this.plan.forDay(this.weekday()));

  protected readonly rows = computed(() => {
    const matched = matchPlan(this.items(), this.logs.forDay(this.date()));
    return this.items().map((item) => ({
      item,
      done: matched.has(item.id),
      complete: isComplete(item),
      sets: describeSets(item.sets),
    }));
  });

  protected readonly doneCount = computed(() => this.rows().filter((row) => row.done).length);
  /** What "done all" would log: the pending entries that are ready to be logged. */
  protected readonly pending = computed(() => this.rows().filter((row) => !row.done && row.complete).map((row) => row.item));

  protected done(item: PlannedExercise): void {
    if (!isComplete(item)) return;
    this.logs.logPlanned(this.date(), item);
    this.toaster.success('fit.plan.loggedOne', { name: titleCase(item.name) });
  }

  protected doneAll(): void {
    const items = this.pending();
    const start = Date.now();
    // A millisecond apart, so the day lists them in the plan's order.
    items.forEach((item, i) => this.logs.logPlanned(this.date(), item, new Date(start + i)));
    this.toaster.success('fit.plan.loggedAll', { count: items.length });
  }
}
