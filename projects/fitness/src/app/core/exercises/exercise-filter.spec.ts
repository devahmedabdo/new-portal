import { describe, expect, it } from 'vitest';

import { Exercise } from '../models';
import { NO_FILTERS, facetValues, filterExercises, instructionLanguages, instructionSteps, titleCase } from './exercise-filter';

const exercise = (id: string, patch: Partial<Exercise>): Exercise => ({
  id,
  name: 'x',
  category: 'chest',
  body_part: 'chest',
  equipment: 'barbell',
  instructions: { en: 'Do it.' },
  instruction_steps: { en: ['Do it.'] },
  muscle_group: 'chest',
  secondary_muscles: [],
  target: 'pectorals',
  image: `images/${id}.jpg`,
  gif_url: `videos/${id}.gif`,
  ...patch,
});

const EXERCISE_FIXTURE: Exercise[] = [
  exercise('0025', { name: 'barbell bench press', equipment: 'barbell', secondary_muscles: ['triceps', 'shoulders'] }),
  exercise('0289', { name: 'dumbbell bench press', equipment: 'dumbbell' }),
  exercise('0043', { name: 'barbell full squat', body_part: 'upper legs', target: 'glutes', muscle_group: 'quadriceps' }),
  exercise('0001', {
    name: '3/4 sit-up',
    body_part: 'waist',
    target: 'abs',
    equipment: 'body weight',
    instruction_steps: { en: ['Lie flat.', 'Curl up.'], es: ['Túmbate.', 'Sube.'], it: [] },
  }),
];

describe('filtering the exercise library', () => {
  it('returns everything without filters', () => {
    expect(filterExercises(EXERCISE_FIXTURE, NO_FILTERS)).toHaveLength(4);
  });

  it('combines the filters', () => {
    const chestBarbell = filterExercises(EXERCISE_FIXTURE, { ...NO_FILTERS, bodyPart: 'chest', equipment: 'barbell' });
    expect(chestBarbell.map((e) => e.id)).toEqual(['0025']);
  });

  it('searches the name, muscles and equipment together', () => {
    // "triceps" is only a secondary muscle of the barbell bench press.
    expect(filterExercises(EXERCISE_FIXTURE, { ...NO_FILTERS, query: 'triceps' }).map((e) => e.id)).toEqual(['0025']);
    expect(filterExercises(EXERCISE_FIXTURE, { ...NO_FILTERS, query: 'dumbbell pectorals' }).map((e) => e.id)).toEqual(['0289']);
    expect(filterExercises(EXERCISE_FIXTURE, { ...NO_FILTERS, query: 'BENCH' })).toHaveLength(2);
  });

  it('offers each distinct value once, sorted', () => {
    expect(facetValues(EXERCISE_FIXTURE, 'equipment')).toEqual(['barbell', 'body weight', 'dumbbell']);
  });
});

describe('instructions', () => {
  const situp = EXERCISE_FIXTURE[3];

  it('uses the asked language where the dataset has it', () => {
    expect(instructionSteps(situp, 'es')).toEqual(['Túmbate.', 'Sube.']);
  });

  it('falls back to English — the dataset has no Arabic', () => {
    expect(instructionSteps(situp, 'ar')).toEqual(['Lie flat.', 'Curl up.']);
    // An empty list counts as missing, too.
    expect(instructionSteps(situp, 'it')).toEqual(['Lie flat.', 'Curl up.']);
  });

  it('lists only the languages with steps', () => {
    expect(instructionLanguages(situp)).toEqual(['en', 'es']);
  });

  it('title-cases the lower-case names', () => {
    expect(titleCase('3/4 sit-up')).toBe('3/4 Sit-Up');
    expect(titleCase('barbell bench press')).toBe('Barbell Bench Press');
  });
});
