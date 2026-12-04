import { describe, expect, it } from 'vitest';

import { foldName, patientHint, phoneTail, possibleDuplicates } from './patient-match';

describe('telling whether a patient typed in as new is already registered', () => {
  it('reads one name however it was spelled', () => {
    expect(foldName('أحمد  محمّد')).toBe(foldName('احمد محمد'));
    expect(foldName('فاطمة')).toBe(foldName('فاطمه'));
    expect(foldName('مصطفى')).toBe(foldName('مصطفي'));
    expect(foldName('  Sara Ali ')).toBe('sara ali');
    expect(foldName('احمد')).not.toBe(foldName('محمود'));
  });

  it('reads one phone however it was typed — and a fragment as nothing', () => {
    expect(phoneTail('010 1234 5678')).toBe(phoneTail('+201012345678'));
    expect(phoneTail('٠١٠١٢٣٤٥٦٧٨')).toBe(phoneTail('01012345678'));
    expect(phoneTail('0101')).toBe('');
    expect(phoneTail(null)).toBe('');
  });

  it('names the registered patients with the same name or the same number, both first, each once', () => {
    const rows = [
      { _id: 'a', label: 'أحمد محمد', phone: '01099999999' },
      { _id: 'b', label: 'Mona', phone: '010 1234 5678' },
      { _id: 'c', label: 'احمد محمد', phone: '01012345678' },
      { _id: 'd', label: 'Someone else', phone: '01111111111' },
      { _id: 'c', label: 'احمد محمد', phone: '01012345678' }, // found by both searches
    ];
    const found = possibleDuplicates('احمد محمد', '01012345678', rows);
    expect(found.map((d) => d.row._id)).toEqual(['c', 'a', 'b']);
    expect(found[0]).toMatchObject({ sameName: true, samePhone: true });
    expect(found[1]).toMatchObject({ sameName: true, samePhone: false });
    expect(found[2]).toMatchObject({ sameName: false, samePhone: true });

    // A phone too short to name anyone matches nobody by phone.
    expect(possibleDuplicates('', '0101', rows)).toEqual([]);
  });

  it('writes the line under a suggestion: code, phone and age', () => {
    const born = new Date();
    born.setFullYear(born.getFullYear() - 34);
    born.setMonth(born.getMonth() - 1);
    const row = { _id: 'a', label: 'أحمد', code: 'P-0012', phone: '01012345678', dateOfBirth: born.toISOString() };
    expect(patientHint(row, 'en')).toBe('P-0012 · 01012345678 · 34 years');
    expect(patientHint({ ...row, phone: '' }, 'ar')).toBe('P-0012 · 34 سنة');
    expect(patientHint(null, 'en')).toBe('');
  });
});
