import { describe, expect, it } from 'vitest';

import { VisitRow } from '../data-access/visits.models';
import { clinicalLines, recordedAnswers } from './clinical-summary';

describe('the clinical answers as the open visit reads them', () => {
  it('says each answer under its question, a no included, in the questions’ own order', () => {
    const lines = clinicalLines([
      { key: 'anticoagulant', value: true, detail: 'warfarin' },
      { key: 'fasting', value: false },
      { key: 'lastDoseHours', value: 6 },
      { key: 'currentMedications', value: true, detail: 'Metformin 500' },
    ]);

    expect(lines.map((line) => line.key)).toEqual(['fasting', 'anticoagulant', 'lastDoseHours', 'currentMedications']);
    expect(lines[0]).toMatchObject({ answer: 'no', detail: null });
    // A choice by its NAME, never the stored value.
    expect(lines[1]).toMatchObject({ answer: 'yes', detail: { ar: 'وارفارين', en: 'Warfarin' } });
    // A number question has no yes or no: the number, with its unit.
    expect(lines[2]).toMatchObject({ answer: null, detail: { ar: '6 ساعة', en: '6 h' } });
    // What reception typed, as typed.
    expect(lines[3].detail).toEqual({ ar: 'Metformin 500', en: 'Metformin 500' });
  });

  it('gives a follow-up only after a yes, with its hours', () => {
    expect(clinicalLines([{ key: 'fasting', value: true, detail: 12 }])[0].detail).toEqual({ ar: '12 ساعة', en: '12 h' });
    expect(clinicalLines([{ key: 'fasting', value: false, detail: 12 }])[0].detail).toBeNull();
    expect(clinicalLines([{ key: 'fasting', value: true }])[0].detail).toBeNull();
  });

  it('skips what this version does not know, and a number left blank', () => {
    expect(clinicalLines([{ key: 'retired' as never, value: true }, { key: 'lastDoseHours', value: '' as never }])).toEqual([]);
    expect(clinicalLines(null)).toEqual([]);
  });

  it('reads a visit from before the questions by the two flags it carried', () => {
    const old = { fasting: true, onBloodThinners: false } as VisitRow;
    expect(recordedAnswers(old)).toEqual([{ key: 'fasting', value: true }]);
    expect(recordedAnswers({ ...old, clinicalAnswers: [] } as VisitRow)).toEqual([]);
    expect(recordedAnswers(null)).toEqual([]);
  });
});
