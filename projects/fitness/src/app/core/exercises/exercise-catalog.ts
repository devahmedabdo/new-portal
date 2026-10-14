/**
 * The exercise library.
 *
 * 1,324 exercises in one 8.7 MB file, served by the app itself from
 * `exercises/data/exercises.json` (see `tools/link-fitness-dataset.mjs`). It is
 * fetched once, on the first screen that needs it — never at start-up, so
 * logging a meal never waits on it — and kept for the session.
 *
 * Offline it comes from the service worker, which caches the file together
 * with every image and GIF when the app is installed (`ngsw-config.json`). The
 * media URLs are relative for the same reason: they are exactly the keys the
 * worker cached them under.
 */
import { HttpClient } from '@angular/common/http';
import { Injectable, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { Exercise } from '../models';
import { facetValues } from './exercise-filter';

export const EXERCISES_URL = 'exercises/data/exercises.json';

export type CatalogStatus = 'idle' | 'loading' | 'ready' | 'error';

@Injectable({ providedIn: 'root' })
export class ExerciseCatalog {
  private readonly http = inject(HttpClient);
  private readonly list = signal<readonly Exercise[]>([]);
  private pending: Promise<void> | null = null;

  readonly status = signal<CatalogStatus>('idle');
  readonly all = this.list.asReadonly();

  private readonly index = computed(() => new Map(this.list().map((e) => [e.id, e])));

  readonly bodyParts = computed(() => facetValues(this.list(), 'body_part'));
  readonly targets = computed(() => facetValues(this.list(), 'target'));
  readonly equipment = computed(() => facetValues(this.list(), 'equipment'));

  /** Fetches the list once; a failed attempt can be retried by calling again. */
  load(): Promise<void> {
    if (this.status() === 'ready') return Promise.resolve();
    this.pending ??= this.fetch();
    return this.pending;
  }

  getById(id: string): Exercise | undefined {
    return this.index().get(id);
  }

  /** Takes anything with the dataset's `image` path — a library row, or the copy on a log. */
  imageUrl(exercise: Pick<Exercise, 'image'>): string {
    return `exercises/${exercise.image}`;
  }

  gifUrl(exercise: Exercise): string {
    return `exercises/${exercise.gif_url}`;
  }

  /** For specs: install a list without a request. */
  useData(list: readonly Exercise[]): void {
    this.list.set(list);
    this.status.set('ready');
  }

  private async fetch(): Promise<void> {
    this.status.set('loading');
    try {
      const data = await firstValueFrom(this.http.get<Exercise[]>(EXERCISES_URL));
      this.list.set(Array.isArray(data) ? data : []);
      this.status.set('ready');
    } catch (error) {
      console.error('[fitness] could not load the exercise library', error);
      this.status.set('error');
    } finally {
      this.pending = null;
    }
  }
}
