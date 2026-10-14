import { Injectable, computed, inject, signal } from '@angular/core';

import { ExerciseCatalog } from '../../core/exercises/exercise-catalog';
import { NO_FILTERS, filterExercises } from '../../core/exercises/exercise-filter';

export const EXERCISE_PAGE = 24;

/**
 * The library's search and filters, kept for the session.
 *
 * In a root service rather than the page, so opening an exercise and coming
 * back lands on the same search, the same filters and the same scroll depth
 * — not on a reset list of 1,324.
 */
@Injectable({ providedIn: 'root' })
export class ExerciseBrowserState {
  private readonly catalog = inject(ExerciseCatalog);

  readonly query = signal(NO_FILTERS.query);
  readonly bodyPart = signal(NO_FILTERS.bodyPart);
  readonly target = signal(NO_FILTERS.target);
  readonly equipment = signal(NO_FILTERS.equipment);
  readonly limit = signal(EXERCISE_PAGE);

  readonly results = computed(() =>
    filterExercises(this.catalog.all(), {
      query: this.query(),
      bodyPart: this.bodyPart(),
      target: this.target(),
      equipment: this.equipment(),
    }),
  );
  readonly visible = computed(() => this.results().slice(0, this.limit()));
  readonly filtered = computed(() => !!(this.query() || this.bodyPart() || this.target() || this.equipment()));

  /** Any change of search starts again from the first page. */
  set(field: 'query' | 'bodyPart' | 'target' | 'equipment', value: string): void {
    this[field].set(value ?? '');
    this.limit.set(EXERCISE_PAGE);
  }

  clear(): void {
    this.query.set('');
    this.bodyPart.set('');
    this.target.set('');
    this.equipment.set('');
    this.limit.set(EXERCISE_PAGE);
  }
}
