import { describe, expect, it } from 'vitest';

import { ageAt, birthDay, dateOfBirthFor, formatAge, isoDay } from './patient-age';

describe('a patient age', () => {
  it('counts whole years, then months, then the days left over', () => {
    expect(ageAt('1990-05-14', new Date(2026, 8, 15))).toEqual({ years: 36, months: 4, days: 1 });
    expect(ageAt('2026-09-15', new Date(2026, 8, 15))).toEqual({ years: 0, months: 0, days: 0 });
  });

  it('reads a stored date of birth as the day it names, whatever the time zone', () => {
    expect(isoDay(birthDay('1990-05-14T00:00:00.000Z')!)).toBe('1990-05-14');
    expect(ageAt('1990-05-14T00:00:00.000Z', new Date(2026, 8, 15))).toEqual({ years: 36, months: 4, days: 1 });
  });

  it('borrows across a short month without going negative', () => {
    // 31 January to 1 March: February has no 31st.
    expect(ageAt('2026-01-31', new Date(2026, 2, 1))).toEqual({ years: 0, months: 1, days: 1 });
  });

  it('has no age for a birth after the day asked about, or a date it cannot read', () => {
    expect(ageAt('2026-09-16', new Date(2026, 8, 15))).toBeNull();
    expect(ageAt('not a date')).toBeNull();
    expect(ageAt(null)).toBeNull();
  });

  it('turns a typed age back into the date of birth it stands for', () => {
    const today = new Date(2026, 8, 15);
    const born = dateOfBirthFor({ years: 36, months: 4, days: 1 }, today)!;
    expect(isoDay(born)).toBe('1990-05-14');
    expect(ageAt(isoDay(born), today)).toEqual({ years: 36, months: 4, days: 1 });
    // What a form holds: strings, and blanks that count as none.
    expect(isoDay(dateOfBirthFor({ years: '2', months: null, days: '' }, today)!)).toBe('2024-09-15');
  });

  it('prints years only from the first birthday on, in the report language', () => {
    expect(formatAge({ years: 36, months: 4, days: 1 }, 'en')).toBe('36 years');
    expect(formatAge({ years: 1, months: 0, days: 12 }, 'en')).toBe('1 year');
    expect(formatAge({ years: 36, months: 4, days: 1 }, 'ar')).toBe('36 سنة');
    expect(formatAge({ years: 5, months: 2, days: 3 }, 'ar')).toBe('5 سنوات');
  });

  it('prints months and days under a year, where they are the age', () => {
    expect(formatAge({ years: 0, months: 4, days: 1 }, 'en')).toBe('4 months 1 day');
    expect(formatAge({ years: 0, months: 0, days: 12 }, 'en')).toBe('12 days');
    expect(formatAge({ years: 0, months: 0, days: 0 }, 'en')).toBe('0 days');
    expect(formatAge({ years: 0, months: 11, days: 3 }, 'ar')).toBe('11 شهر 3 أيام');
  });});
