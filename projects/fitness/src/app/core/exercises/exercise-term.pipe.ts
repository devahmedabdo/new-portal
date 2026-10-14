import { Pipe, PipeTransform, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

import { titleCase } from './exercise-filter';

/** `"cardiovascular system"` → `cardiovascular_system`, the bundle key under `fit.terms`. */
export const termKey = (value: string): string => `fit.terms.${value.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;

/**
 * `{{ exercise.target | exerciseTerm }}` — a body part, muscle or piece of
 * equipment in the interface language.
 *
 * The dataset has these as English lower-case words (85 of them). The
 * bundles translate every one, and a value the bundles do not know — a newer
 * dataset — still reads as its own words, title-cased, rather than as a key.
 */
@Pipe({ name: 'exerciseTerm' })
export class ExerciseTermPipe implements PipeTransform {
  private readonly transloco = inject(TranslocoService);

  transform(value: string | null | undefined): string {
    if (!value) return '';
    const key = termKey(value);
    const translated = this.transloco.translate(key);
    return translated && translated !== key ? translated : titleCase(value);
  }
}
