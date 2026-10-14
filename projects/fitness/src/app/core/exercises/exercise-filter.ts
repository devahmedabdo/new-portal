/** Searching and filtering the exercise list — pure, so it is tested without a browser. */
import { Exercise } from '../models';

export interface ExerciseFilters {
  query: string;
  bodyPart: string;
  target: string;
  equipment: string;
}

export const NO_FILTERS: ExerciseFilters = { query: '', bodyPart: '', target: '', equipment: '' };

/**
 * Exercises matching every set filter and every word of the query.
 *
 * The query is matched against the name AND the muscles and equipment, so
 * "dumbbell chest" finds a dumbbell press — people search by what they have
 * and what they want to train, not only by the exercise's name.
 */
export function filterExercises(list: readonly Exercise[], filters: ExerciseFilters): Exercise[] {
  const words = filters.query.toLowerCase().split(/\s+/).filter(Boolean);
  return list.filter((e) => {
    if (filters.bodyPart && e.body_part !== filters.bodyPart) return false;
    if (filters.target && e.target !== filters.target) return false;
    if (filters.equipment && e.equipment !== filters.equipment) return false;
    if (!words.length) return true;
    const haystack = [e.name, e.target, e.body_part, e.equipment, e.muscle_group, ...(e.secondary_muscles ?? [])]
      .join(' ')
      .toLowerCase();
    return words.every((word) => haystack.includes(word));
  });
}

/** The distinct values of one field, sorted — the options of a filter. */
export function facetValues(list: readonly Exercise[], field: 'body_part' | 'target' | 'equipment'): string[] {
  return [...new Set(list.map((e) => e[field]).filter(Boolean))].sort((a, b) => a.localeCompare(b));
}

/** Steps in `lang`, falling back to English — the dataset has no Arabic. */
export function instructionSteps(exercise: Exercise, lang: string): string[] {
  const steps = exercise.instruction_steps?.[lang];
  if (steps?.length) return steps;
  const fallback = exercise.instruction_steps?.['en'];
  if (fallback?.length) return fallback;
  const text = exercise.instructions?.[lang] ?? exercise.instructions?.['en'] ?? '';
  return text ? [text] : [];
}

/** The instruction languages this exercise actually has. */
export function instructionLanguages(exercise: Exercise): string[] {
  return Object.keys(exercise.instruction_steps ?? {}).filter((lang) => exercise.instruction_steps[lang]?.length);
}

/** "3/4 sit-up" → "3/4 Sit-Up": the dataset stores every name lower-case. */
export function titleCase(text: string): string {
  return text.replace(/(^|[\s\-(/])([a-z])/g, (_, lead: string, letter: string) => lead + letter.toUpperCase());
}
