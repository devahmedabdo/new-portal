import { ResultEntryBackend } from '@lab-shared/results';

import type { TemplateTestsApi } from '../../data-access/catalogue-templates.api';

/**
 * The patient an analysis's entry form is TRIED for in the portal: the intervals
 * are chosen for them, exactly as a laboratory's server chooses them for a real
 * patient. Nobody is stored — there is no patient, no visit and no result.
 */
export interface SamplePatient {
  gender: 'male' | 'female';
  /** In `ageUnit`s. */
  age: number;
  ageUnit: SampleAgeUnit;
  /** A woman's only. */
  pregnant: boolean;
  /** A pregnancy's only; null when not given. */
  trimester: 1 | 2 | 3 | null;
}

export const SAMPLE_AGE_UNITS = ['year', 'month', 'day'] as const;
export type SampleAgeUnit = (typeof SAMPLE_AGE_UNITS)[number];

/** An adult woman: the population most catalogue intervals are written for first. */
export const DEFAULT_SAMPLE_PATIENT: SamplePatient = {
  gender: 'female',
  age: 30,
  ageUnit: 'year',
  pregnant: false,
  trimester: null,
};

/** The server's own lengths (`reference-resolution.ts`), so a band edge falls where it does there. */
const DAYS_PER_YEAR = 365.2425;
const DAYS_PER_MONTH = DAYS_PER_YEAR / 12;

/**
 * The sample's age in whole days, as the server matches it.
 *
 * Rounded UP: a band starts at its lower bound, inclusive (`18 years` is
 * 6574.365 days), so "18 years" has to land on or after it — 6575 — to be in
 * the adult band and out of the child one, which is what anyone typing 18
 * means. Rounding down would put an 18-year-old with the children.
 */
export function sampleAgeDays(sample: Pick<SamplePatient, 'age' | 'ageUnit'>): number {
  const age = Math.max(0, Number(sample.age) || 0);
  if (sample.ageUnit === 'day') return Math.floor(age);
  return Math.ceil(age * (sample.ageUnit === 'month' ? DAYS_PER_MONTH : DAYS_PER_YEAR));
}

/** The query `GET /catalogue-templates/tests/:id/entry-sheet` reads. */
export function samplePatientQuery(sample: SamplePatient): string {
  const query = new URLSearchParams({
    gender: sample.gender,
    ageDays: String(sampleAgeDays(sample)),
  });
  if (sample.gender === 'female') {
    query.set('pregnant', String(sample.pregnant));
    if (sample.pregnant && sample.trimester) query.set('trimester', String(sample.trimester));
  }
  return query.toString();
}

/**
 * What stands behind the result entry form in the portal: the catalogue's sheet
 * for the sample patient, and the standard microbiology lists. No `enter` — so
 * the form is a TRIAL: it previews every flag, formula and check, and has no
 * Save. No earlier results, no pictures, no report to print.
 */
export function trialEntryBackend(api: TemplateTestsApi, sample: SamplePatient): ResultEntryBackend {
  return {
    sheet: (testId) => api.entrySheet(testId, sample),
    microbiologyLists: () => api.microbiologyLists(),
  };
}
