import { describe, expect, it } from 'vitest';

import {
  CLINICAL_QUESTIONS,
  CLINICAL_QUESTION_KEYS,
  MAX_CLINICAL_TEXT,
  answersFor,
  cleanAnswers,
  clinicalQuestion,
  followUpChoice,
  questionsAsked,
} from './clinical-questions';

/**
 * The clinical question table.
 *
 * The keys are written out here rather than derived, so a key added on the API
 * without wording here — which would ask a blank question — fails as a test.
 * They mirror `CLINICAL_QUESTIONS` in `libs/shared/src/labs/clinical-questions.ts`.
 */
const EXPECTED = [
  'fasting',
  'anticoagulant',
  'previousInfection',
  'vaccinated',
  'antiviralTherapy',
  'antibiotics',
  'acidSuppressants',
  'diabetesTreatment',
  'thyroidMedication',
  'biotin',
  'hormoneTherapy',
  'corticosteroids',
  'ironSupplements',
  'recentTransfusion',
  'lastDoseHours',
  'currentMedications',
  'clinicalIndication',
];

describe('the clinical question table', () => {
  it('holds exactly the keys the API accepts, in the order a visit asks them', () => {
    expect([...CLINICAL_QUESTION_KEYS]).toEqual(EXPECTED);
    expect(MAX_CLINICAL_TEXT).toBe(200);
  });

  it('words every question, follow-up, unit and choice in both languages', () => {
    const worded = (label: { ar: string; en: string }) => !!label.ar.trim() && !!label.en.trim();
    for (const question of CLINICAL_QUESTIONS) {
      expect(worded(question.label), question.key).toBe(true);
      if (question.kind === 'number') {
        expect(worded(question.unit), question.key).toBe(true);
        expect(question.max).toBeGreaterThan(question.min);
        continue;
      }
      const followUp = question.followUp;
      if (!followUp) continue;
      expect(worded(followUp.label), question.key).toBe(true);
      if (followUp.kind === 'number') expect(worded(followUp.unit), question.key).toBe(true);
      if (followUp.kind === 'choice') {
        expect(new Set(followUp.options.map((option) => option.value)).size).toBe(followUp.options.length);
        for (const option of followUp.options) expect(worded(option.label), `${question.key}.${option.value}`).toBe(true);
      }
    }
  });

  it('asks fasting with its hours, and blood thinners with the drug', () => {
    const fasting = clinicalQuestion('fasting')!;
    expect(fasting.kind === 'yesNo' && fasting.followUp?.kind).toBe('number');
    const thinners = clinicalQuestion('anticoagulant')!;
    expect(followUpChoice(thinners, 'warfarin')?.en).toBe('Warfarin');
    expect(followUpChoice(thinners, 'aspirin-and-hope')).toBeNull();
    expect(clinicalQuestion('pregnancy')).toBeNull();
  });
});

describe('what a visit asks', () => {
  it('asks each key once, across every test, in the table’s order', () => {
    const asked = questionsAsked([['anticoagulant', 'fasting'], ['fasting'], null, ['nonsense']]);
    expect(asked.map((question) => question.key)).toEqual(['fasting', 'anticoagulant']);
  });

  it('keeps asking what was already answered, though no test asks it any more', () => {
    expect(questionsAsked([], ['biotin']).map((question) => question.key)).toEqual(['biotin']);
  });
});

describe('the answers a visit saves', () => {
  it('keeps a no, drops a follow-up that was not asked, and trims what was typed', () => {
    expect(
      cleanAnswers([
        { key: 'fasting', value: false, detail: 10 },
        { key: 'antibiotics', value: true, detail: '  amoxicillin ' },
        { key: 'previousInfection', value: true, detail: '   ' },
      ]),
    ).toEqual([
      { key: 'fasting', value: false },
      { key: 'previousInfection', value: true },
      { key: 'antibiotics', value: true, detail: 'amoxicillin' },
    ]);
  });

  it('reads the hours as a number, and a blank as none rather than zero', () => {
    expect(cleanAnswers([{ key: 'fasting', value: true, detail: '12' as never }])).toEqual([
      { key: 'fasting', value: true, detail: 12 },
    ]);
    expect(cleanAnswers([{ key: 'fasting', value: true, detail: '' as never }])).toEqual([
      { key: 'fasting', value: true },
    ]);
    expect(cleanAnswers([{ key: 'lastDoseHours', value: '' as never }])).toEqual([]);
    expect(cleanAnswers([{ key: 'lastDoseHours', value: 0 }])).toEqual([{ key: 'lastDoseHours', value: 0 }]);
  });

  it('saves what the screen shows: an untouched switch as no, a blank number as nothing, an unasked question not at all', () => {
    const asked = questionsAsked([['fasting', 'lastDoseHours', 'biotin']]);
    expect(
      answersFor(asked, [
        { key: 'biotin', value: true },
        { key: 'antibiotics', value: true, detail: 'from a test taken off' },
      ]),
    ).toEqual([
      { key: 'fasting', value: false },
      { key: 'biotin', value: true },
    ]);
  });

  it('caps a typed follow-up at the length the API keeps', () => {
    const [answer] = cleanAnswers([{ key: 'antibiotics', value: true, detail: 'x'.repeat(500) }]);
    expect(String(answer.detail)).toHaveLength(MAX_CLINICAL_TEXT);
  });
});
