import { describe, expect, it } from 'vitest';

import { DoctorReviewRecord, PatientReviewRecord } from './data-access/merge.models';
import { defaultOption, fieldOptions, majoritySex, MERGE_FIELDS, mergeWarnings, profileOf, suggestedKeep } from './merge-fields';

function patient(id: string, extra: Partial<PatientReviewRecord> = {}): PatientReviewRecord {
  return {
    _id: id,
    code: `P-${id}`,
    name: 'نضال نبهان',
    gender: 'male' as PatientReviewRecord['gender'],
    dateOfBirth: '1980-01-01T00:00:00.000Z',
    insuranceCompany: null,
    status: 'active',
    createdAt: '2020-01-01T00:00:00.000Z',
    restored: false,
    holds: { visits: 1 },
    firstVisitAt: null,
    lastVisitAt: null,
    ...extra,
  };
}

const field = (key: string) => MERGE_FIELDS.patients.find((candidate) => candidate.key === key)!;

describe('what the record kept takes from the others', () => {
  it('fills a field the kept record lacks from a ticked one, and sends only that', () => {
    const kept = patient('1');
    const dup = patient('2', { phone: '0599123456', name: 'نضال  نبهان ' });
    const chosen = new Map(
      MERGE_FIELDS.patients.map((f) => {
        const options = fieldOptions(f, kept, [dup]);
        return [f.key, defaultOption(f, kept, options)] as const;
      }),
    );
    // The kept record's own name stays the default; the phone comes from the duplicate.
    expect(profileOf(MERGE_FIELDS.patients, kept, chosen)).toEqual({ phone: '0599123456' });
  });

  it('sends nothing when the person takes nothing — the kept record stays as it is', () => {
    const kept = patient('1', { phone: '0100' });
    const dup = patient('2');
    const chosen = new Map(MERGE_FIELDS.patients.map((f) => [f.key, defaultOption(f, kept, fieldOptions(f, kept, [dup]))] as const));
    expect(profileOf(MERGE_FIELDS.patients, kept, chosen)).toEqual({});
  });

  it('offers each distinct value once, the kept record’s first, and never an empty one', () => {
    const kept = patient('1', { phone: '0100' });
    const options = fieldOptions(field('phone'), kept, [patient('2', { phone: '0200' }), patient('3', { phone: '0100' }), patient('4')]);
    expect(options.map((option) => option.value)).toEqual(['0100', '0200']);
  });

  it('offers the notes of all of them together, beside each one', () => {
    const options = fieldOptions(field('notes'), patient('1', { notes: 'diabetic' }), [patient('2', { notes: 'fasting' })]);
    expect(options.map((option) => option.value)).toEqual(['diabetic', 'fasting', 'diabetic\nfasting']);
    expect(options[2].combined).toBe(true);
  });

  it('sends an insurer by its id, and a doctor’s commission as the two fields the API takes', () => {
    const insurer = field('insuranceCompany');
    const kept = patient('1');
    const options = fieldOptions(insurer, kept, [patient('2', { insuranceCompany: { _id: 'ins1', name: 'Tawuniya' } })]);
    expect(profileOf([insurer], kept, new Map([['insuranceCompany', options[0]]]))).toEqual({ insuranceCompany: 'ins1' });

    const commission = MERGE_FIELDS.doctors.find((f) => f.key === 'commission')!;
    const doctor = (id: string, on: boolean, rate: number): DoctorReviewRecord => ({
      _id: id, name: 'احمد', status: 'active', createdAt: '', restored: false, holds: {}, firstVisitAt: null, lastVisitAt: null,
      commissionEnabled: on, commissionRate: rate,
    });
    const doctorOptions = fieldOptions(commission, doctor('1', false, 0), [doctor('2', true, 10)]);
    expect(profileOf([commission], doctor('1', false, 0), new Map([['commission', doctorOptions[1]]]))).toEqual({
      commissionEnabled: true,
      commissionRate: 10,
    });
  });
});

describe('why records may not be one person', () => {
  it('says so when the sexes differ (decided by visits, so a warning, not an alarm), loudest when national IDs differ', () => {
    const warnings = mergeWarnings('patients', [
      patient('1', { nationalId: '111' }),
      patient('2', { gender: 'female' as PatientReviewRecord['gender'], nationalId: '222', dateOfBirth: '1990-05-05' }),
    ]);
    expect(warnings).toEqual([
      { key: 'mixedSex', tone: 'warning' },
      { key: 'differentNationalId', tone: 'error' },
      { key: 'differentBirth', tone: 'warning' },
    ]);
  });

  it('says nothing about records that agree, or about a field only one of them has', () => {
    expect(mergeWarnings('patients', [patient('1', { phone: '0100' }), patient('2')])).toEqual([]);
  });
});

describe('the record a review starts with as kept', () => {
  it('is the one with the most visits, the oldest on a tie — and only a starting point', () => {
    const records = [
      patient('1', { holds: { visits: 1 }, createdAt: '2021-01-01' }),
      patient('2', { holds: { visits: 4 }, createdAt: '2022-01-01' }),
      patient('3', { holds: { visits: 4 }, createdAt: '2019-01-01' }),
    ];
    expect(suggestedKeep(records)?._id).toBe('3');
    expect(suggestedKeep([])).toBeNull();
  });
});

describe('the sex of files that disagree, on the screen', () => {
  it('is the one with the most visits — the same rule the server applies to a whole list', () => {
    const male = (id: string, visits: number) => patient(id, { holds: { visits } });
    const female = (id: string, visits: number) => patient(id, { gender: 'female' as PatientReviewRecord['gender'], holds: { visits } });
    expect(majoritySex([male('1', 20), male('2', 10), female('3', 2)], 'female')).toBe('male');
    expect(majoritySex([male('1', 3), male('2', 3), female('3', 12)], 'male')).toBe('female');
    expect(majoritySex([male('1', 2), female('2', 2)], 'female')).toBe('female');
    expect(majoritySex([male('1', 2), male('2', 5)], 'male')).toBeNull();
  });
});
