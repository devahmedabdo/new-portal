import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Btn, Icon, SaControl } from '@space/ui';

import { ExerciseCatalog } from '../../core/exercises/exercise-catalog';
import { filterExercises, titleCase } from '../../core/exercises/exercise-filter';
import { byUsage, exerciseUsage } from '../../core/exercises/exercise-usage';
import { ExerciseTermPipe } from '../../core/exercises/exercise-term.pipe';
import { Exercise, Weekday } from '../../core/models';
import { ExerciseLogStore } from '../../core/stores/exercise-log.store';
import { PlanStore } from '../../core/stores/plan.store';

export interface ExercisePickerData {
  /** Log the picks on this day… */
  date?: string;
  /** …or add them to the weekly plan for this weekday instead. */
  planWeekday?: Weekday;
}

const PAGE = 30;

/**
 * Choose exercises for a day from the library.
 *
 * A tap ADDS and keeps the picker open, with a tick on what was added — a
 * workout is several exercises, and reopening the picker for each would be
 * the slowest part of logging one. Tapping a ticked exercise again removes it.
 *
 * The exercises used most come first (see `exercise-usage.ts`): of the 1,324
 * in the library a person does a dozen, and those should not be behind the
 * fifty chest exercises they never will.
 */
@Component({
  selector: 'app-exercise-picker-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, FormsModule, ModalShell, SaControl, Btn, Icon, ExerciseTermPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('fit.log.pickTitle')" size="lg" variant="top">
        <div class="grid gap-3">
          <sa-control
            icon="search"
            [placeholder]="t('fit.exercises.search')"
            [allow_clear]="true"
            [ngModel]="query()"
            (ngModelChange)="query.set($event ?? ''); limit.set(page)"
            [ngModelOptions]="{ standalone: true }"
          ></sa-control>

          @if (catalog.status() === 'ready') {
            <div class="no-scrollbar -mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
              <button type="button" [class]="chip(!bodyPart())" (click)="bodyPart.set(''); limit.set(page)">{{ t('common.all') }}</button>
              @for (part of catalog.bodyParts(); track part) {
                <button type="button" [class]="chip(bodyPart() === part)" (click)="bodyPart.set(part); limit.set(page)">
                  {{ part | exerciseTerm }}
                </button>
              }
            </div>

            <ul class="grid gap-1.5">
              @for (exercise of visible(); track exercise.id) {
                @if (usedCount() && ($first || $index === usedCount())) {
                  <li class="px-1 pt-1 text-xs font-semibold text-ink-secondary" role="presentation">
                    {{ $first ? t('fit.log.mostUsed') : t('fit.log.allExercises') }}
                  </li>
                }
                <li>
                  <button
                    type="button"
                    class="flex w-full items-center gap-3 rounded-xl border bg-panel p-2 text-start hover:bg-panel-hover"
                    [class]="added().has(exercise.id) ? 'border-brand' : 'border-edge'"
                    [attr.aria-pressed]="added().has(exercise.id)"
                    (click)="toggle(exercise)"
                  >
                    <img
                      class="size-12 shrink-0 rounded-lg bg-white object-contain"
                      [src]="catalog.imageUrl(exercise)"
                      alt=""
                      width="48"
                      height="48"
                      loading="lazy"
                    />
                    <span class="min-w-0 grow">
                      <span class="block truncate text-sm font-medium text-ink" dir="ltr">{{ title(exercise.name) }}</span>
                      <span class="block truncate text-xs text-ink-secondary">
                        {{ exercise.target | exerciseTerm }} · {{ exercise.equipment | exerciseTerm }}
                      </span>
                    </span>
                    @if (usage.get(exercise.id); as used) {
                      <span
                        class="tnum flex shrink-0 items-center gap-0.5 rounded-full bg-panel-secondary px-2 py-0.5 text-[11px] font-semibold text-ink-secondary"
                        [attr.aria-label]="t('fit.log.timesUsed', { count: used.count })"
                        [attr.title]="t('fit.log.timesUsed', { count: used.count })"
                      >
                        <sa-icon icon="history" [size]="12"></sa-icon>
                        {{ used.count }}
                      </span>
                    }
                    <sa-icon
                      class="shrink-0"
                      [class]="added().has(exercise.id) ? 'text-brand' : 'text-ink-muted'"
                      [icon]="added().has(exercise.id) ? 'circle-check' : 'plus'"
                      [size]="20"
                    ></sa-icon>
                  </button>
                </li>
              } @empty {
                <li class="rounded-xl border border-dashed border-edge p-6 text-center text-sm text-ink-secondary">
                  {{ t('fit.exercises.noResults') }}
                </li>
              }
            </ul>

            @if (results().length > visible().length) {
              <sa-btn class="justify-self-center" (clicked)="limit.set(limit() + page)">
                {{ t('fit.common.showMore', { count: results().length - visible().length }) }}
              </sa-btn>
            }
          } @else if (catalog.status() === 'error') {
            <div class="grid justify-items-center gap-2 p-6 text-center">
              <p class="text-sm text-ink">{{ t('fit.exercises.loadFailed') }}</p>
              <sa-btn icon="history" (clicked)="catalog.load()">{{ t('common.retry') }}</sa-btn>
            </div>
          } @else {
            <div class="grid gap-1.5" aria-busy="true">
              @for (placeholder of [1, 2, 3, 4]; track placeholder) {
                <div class="h-16 animate-pulse rounded-xl bg-panel-secondary"></div>
              }
            </div>
          }
        </div>

        <ng-container modalFooter>
          @if (added().size) {
            <span class="me-auto self-center text-sm text-ink-secondary">{{ t('fit.log.addedCount', { count: added().size }) }}</span>
          }
          <sa-btn variant="primary" color="success" icon="circle-check" (clicked)="dialogRef.close()">{{ t('fit.log.done') }}</sa-btn>
        </ng-container>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class ExercisePickerModal {
  private readonly data = inject<ExercisePickerData>(DIALOG_DATA);
  protected readonly dialogRef = inject(DialogRef);
  protected readonly catalog = inject(ExerciseCatalog);
  private readonly logs = inject(ExerciseLogStore);
  private readonly plan = inject(PlanStore);

  protected readonly page = PAGE;
  protected readonly title = titleCase;
  protected readonly query = signal('');
  protected readonly bodyPart = signal('');
  protected readonly limit = signal(PAGE);
  /** Exercise id → the log (or plan row) this picker created for it, so a second tap can remove it. */
  protected readonly added = signal<ReadonlyMap<string, string>>(new Map());

  /**
   * Read once, when the picker opens — not a computed. Every tap here logs
   * the exercise, and a live count would lift it to the top while the list is
   * being worked down: the rows would jump under the finger.
   */
  protected readonly usage = exerciseUsage(this.logs.all(), this.plan.all());

  protected readonly results = computed(() =>
    byUsage(filterExercises(this.catalog.all(), { query: this.query(), bodyPart: this.bodyPart(), target: '', equipment: '' }), this.usage),
  );
  /** How many of the results are used ones — they are the first that many, and get their own heading. */
  protected readonly usedCount = computed(() => this.results().filter((exercise) => this.usage.has(exercise.id)).length);
  protected readonly visible = computed(() => this.results().slice(0, this.limit()));

  constructor() {
    void this.catalog.load();
  }

  /**
   * A tap adds; a second tap takes back what the first one added — and only
   * that: the same exercise logged before the picker was opened is left alone.
   */
  protected toggle(exercise: Exercise): void {
    const created = this.added().get(exercise.id);
    const toPlan = this.data.planWeekday !== undefined;

    if (created) {
      if (toPlan) this.plan.remove(created);
      else this.logs.remove(created);
      this.added.update((map) => {
        const next = new Map(map);
        next.delete(exercise.id);
        return next;
      });
      return;
    }

    const record = toPlan
      ? this.plan.add(this.data.planWeekday!, exercise)
      : this.data.date
        ? this.logs.add(this.data.date, exercise)
        : undefined;
    if (record) this.added.update((map) => new Map(map).set(exercise.id, record.id));
  }

  protected chip(active: boolean): string {
    return (
      'shrink-0 rounded-full border px-3 py-1 text-sm transition-colors ' +
      (active ? 'border-brand bg-brand text-white' : 'border-edge bg-panel text-ink hover:bg-panel-hover')
    );
  }
}
