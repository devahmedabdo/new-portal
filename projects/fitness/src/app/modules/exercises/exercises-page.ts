import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Btn, Icon, Option, SaControl, Select } from '@space/ui';

import { ExerciseCatalog } from '../../core/exercises/exercise-catalog';
import { titleCase } from '../../core/exercises/exercise-filter';
import { ExerciseTermPipe } from '../../core/exercises/exercise-term.pipe';
import { EXERCISE_PAGE, ExerciseBrowserState } from './exercise-browser.state';

/**
 * The exercise library: search, filter, and a card per exercise.
 *
 * 1,324 exercises are never rendered at once — 24 cards, then "show more" —
 * and every image is `loading="lazy"`, so scrolling costs only what is seen.
 */
@Component({
  selector: 'app-exercises-page',
  imports: [TranslocoDirective, FormsModule, RouterLink, Btn, Icon, SaControl, Select, Option, ExerciseTermPipe],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4">
        <div class="flex items-start gap-2">
          <div class="min-w-0 grow">
            <h1 class="text-xl font-bold text-ink">{{ t('fit.exercises.title') }}</h1>
            @if (catalog.status() === 'ready') {
              <p class="text-sm text-ink-secondary">{{ t('fit.exercises.count', { count: state.results().length }) }}</p>
            }
          </div>
          <a
            routerLink="/exercises/plan"
            class="flex shrink-0 items-center gap-1.5 rounded-xl border border-edge bg-panel px-3 py-2 text-sm font-semibold text-ink hover:border-brand hover:text-brand"
          >
            <sa-icon class="text-brand" icon="calendar" [size]="18"></sa-icon>
            {{ t('fit.plan.title') }}
          </a>
        </div>

        @switch (catalog.status()) {
          @case ('error') {
            <div class="grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
              <p class="font-medium text-ink">{{ t('fit.exercises.loadFailed') }}</p>
              <p class="text-sm text-ink-secondary">{{ t('fit.exercises.loadFailedHint') }}</p>
              <sa-btn icon="history" (clicked)="catalog.load()">{{ t('common.retry') }}</sa-btn>
            </div>
          }
          @case ('ready') {
            <sa-control
              icon="search"
              [placeholder]="t('fit.exercises.search')"
              [allow_clear]="true"
              [ngModel]="state.query()"
              (ngModelChange)="state.set('query', $event)"
              [ngModelOptions]="{ standalone: true }"
            ></sa-control>

            <!-- Body part: the first thing people narrow by, so one tap each. -->
            <div class="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4" role="radiogroup" [attr.aria-label]="t('fit.exercises.bodyPart')">
              <button type="button" role="radio" [attr.aria-checked]="!state.bodyPart()" [class]="chip(!state.bodyPart())" (click)="state.set('bodyPart', '')">
                {{ t('common.all') }}
              </button>
              @for (part of catalog.bodyParts(); track part) {
                <button type="button" role="radio" [attr.aria-checked]="state.bodyPart() === part" [class]="chip(state.bodyPart() === part)" (click)="state.set('bodyPart', part)">
                  {{ part | exerciseTerm }}
                </button>
              }
            </div>

            <div class="grid grid-cols-2 gap-3">
              <sa-select
                [label]="t('fit.exercises.target')"
                [placeholder]="t('common.all')"
                [show_search]="true"
                [ngModel]="state.target()"
                (ngModelChange)="state.set('target', $event)"
                [ngModelOptions]="{ standalone: true }"
              >
                @for (target of catalog.targets(); track target) {
                  <sa-option [value]="target" [label]="target | exerciseTerm"></sa-option>
                }
              </sa-select>
              <sa-select
                [label]="t('fit.exercises.equipment')"
                [placeholder]="t('common.all')"
                [show_search]="true"
                [ngModel]="state.equipment()"
                (ngModelChange)="state.set('equipment', $event)"
                [ngModelOptions]="{ standalone: true }"
              >
                @for (item of catalog.equipment(); track item) {
                  <sa-option [value]="item" [label]="item | exerciseTerm"></sa-option>
                }
              </sa-select>
            </div>

            <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3">
              @for (exercise of state.visible(); track exercise.id) {
                <li>
                  <a
                    [routerLink]="['/exercises', exercise.id]"
                    class="flex h-full flex-col overflow-hidden rounded-2xl border border-edge bg-panel hover:border-brand/50"
                  >
                    <img
                      class="aspect-square w-full bg-white object-contain"
                      [src]="catalog.imageUrl(exercise)"
                      [alt]="title(exercise.name)"
                      width="180"
                      height="180"
                      loading="lazy"
                      decoding="async"
                    />
                    <span class="grid gap-0.5 p-3">
                      <span class="line-clamp-2 text-sm font-medium leading-snug text-ink" dir="ltr">{{ title(exercise.name) }}</span>
                      <span class="truncate text-xs text-ink-secondary">
                        {{ exercise.target | exerciseTerm }} · {{ exercise.equipment | exerciseTerm }}
                      </span>
                    </span>
                  </a>
                </li>
              } @empty {
                <li class="col-span-full grid justify-items-center gap-3 rounded-2xl border border-dashed border-edge p-8 text-center">
                  <p class="font-medium text-ink">{{ t('fit.exercises.noResults') }}</p>
                  <sa-btn (clicked)="state.clear()">{{ t('fit.exercises.clearFilters') }}</sa-btn>
                </li>
              }
            </ul>

            @if (state.results().length > state.visible().length) {
              <sa-btn class="justify-self-center" (clicked)="state.limit.set(state.limit() + page)">
                {{ t('fit.common.showMore', { count: state.results().length - state.visible().length }) }}
              </sa-btn>
            }
          }
          @default {
            <!-- Loading: the shape of the page, not a spinner in a void. -->
            <ul class="grid grid-cols-2 gap-3 sm:grid-cols-3" aria-busy="true">
              @for (placeholder of placeholders; track placeholder) {
                <li class="aspect-[3/4] animate-pulse rounded-2xl bg-panel"></li>
              }
            </ul>
          }
        }
      </div>
    </ng-container>
  `,
})
export class ExercisesPage {
  protected readonly catalog = inject(ExerciseCatalog);
  protected readonly state = inject(ExerciseBrowserState);
  protected readonly page = EXERCISE_PAGE;
  protected readonly placeholders = Array.from({ length: 6 }, (_, i) => i);
  protected readonly title = titleCase;

  constructor() {
    void this.catalog.load();
  }

  protected chip(active: boolean): string {
    return (
      'shrink-0 rounded-full border px-3.5 py-1.5 text-sm transition-colors ' +
      (active ? 'border-brand bg-brand text-white' : 'border-edge bg-panel text-ink hover:bg-panel-hover')
    );
  }
}
