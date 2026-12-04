import { describe, expect, it } from 'vitest';

import { PickerTest } from './picker-catalogue';
import { indexTests, searchTests } from './picker-search';

const test = (code: string, name: string): PickerTest => ({ _id: code, code, name, sampleType: 'blood' });

/** In the server's order: by code. */
const CATALOGUE = indexTests([
  test('CBC', 'Complete Blood Count'),
  test('FBS', 'Fasting Blood Sugar (Glucose)'),
  test('GLU', 'Glucose'),
  test('GLU-PP', 'Glucose, 2 h post-prandial'),
  test('HBA1C', 'Haemoglobin A1c'),
  test('TSH', 'هرمون الغدة الدرقية'),
]);

const codes = (typed: string) => searchTests(CATALOGUE, typed).map((found) => found.code);

describe('finding a test in the picker', () => {
  it('returns the whole catalogue, in its own order, for an empty search', () => {
    expect(codes('')).toEqual(['CBC', 'FBS', 'GLU', 'GLU-PP', 'HBA1C', 'TSH']);
    expect(codes('   ')).toHaveLength(6);
  });

  it('puts the exact code first, then what starts with it, then what merely contains it', () => {
    expect(codes('glu')).toEqual(['GLU', 'GLU-PP', 'FBS']);
  });

  it('finds a test by its abbreviation, typed exactly first — a laboratory coded by number (2026-12-03)', () => {
    const numbered = indexTests([
      { _id: '1', code: '1', name: 'Fasting blood sugar', shortName: 'FBS', sampleType: 'blood' },
      { _id: '11', code: '11', name: 'Creatinine clearance', sampleType: 'urine' },
      { _id: '12', code: '12', name: 'Creatinine', shortName: 'CR', sampleType: 'blood' },
    ]);
    const found = (typed: string) => searchTests(numbered, typed).map((test) => test.code);
    expect(found('cr')).toEqual(['12', '11']);
    expect(found('FBS')).toEqual(['1']);
  });

  it('ignores case and spacing, and wants every word, in any order', () => {
    expect(codes('  BLOOD   count ')).toEqual(['CBC']);
    expect(codes('count blood')).toEqual(['CBC']);
    expect(codes('blood glucose')).toEqual(['FBS']);
    expect(codes('hba1c')).toEqual(['HBA1C']);
  });

  it('reads Arabic however its alef, ta marbuta and diacritics were typed', () => {
    expect(codes('الغده')).toEqual(['TSH']);
    expect(codes('هُرمون')).toEqual(['TSH']);
    expect(codes('الدرقيه')).toEqual(['TSH']);
  });

  it('searches both languages of a bilingual name', () => {
    const bilingual = indexTests([
      { ...test('TSH', ''), name: { ar: 'هرمون الغدة الدرقية', en: 'Thyroid Stimulating Hormone' } as never },
    ]);
    expect(searchTests(bilingual, 'thyroid')).toHaveLength(1);
    expect(searchTests(bilingual, 'الدرقية')).toHaveLength(1);
  });

  it('finds nothing rather than everything for a search that matches nothing', () => {
    expect(codes('xyz')).toEqual([]);
  });
});
