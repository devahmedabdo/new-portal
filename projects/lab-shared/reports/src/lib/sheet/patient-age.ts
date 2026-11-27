import type { ReportLanguage } from '../report-design.models';

/**
 * A patient's age as a laboratory reads it — whole years, then months, then
 * days — and the date of birth an age typed at reception stands for.
 *
 * The API stores a date of birth, never an age: an age is stale the day after
 * it is typed, and every reference interval is chosen by the age at sampling.
 * So a form that takes an age turns it into a date of birth, and a report
 * prints the age the patient was ON THE VISIT — which a reprint next year still
 * agrees with.
 */

export interface AgeParts {
  years: number;
  months: number;
  days: number;
}

/** An age as a form holds it: whatever was typed in each box, blank included. */
export type TypedAge = Partial<Record<keyof AgeParts, number | string | null>>;

const DAY_MS = 86_400_000;

/**
 * The calendar day a date of birth names. The API stores it as that day's UTC
 * midnight, so its date part is read as written — a browser west of Greenwich
 * would otherwise put the birthday a day early.
 */
export function birthDay(value: string | Date | null | undefined): Date | null {
  if (!value) return null;
  if (typeof value === 'string') {
    const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(value);
    if (match) return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }
  return localDay(value);
}

/** The local calendar day of an instant — a visit's `createdAt`, or now. */
function localDay(value: string | Date): Date | null {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

/** The same day of the month `months` away — that month's last day when it is shorter. */
function addMonths(date: Date, months: number): Date {
  const target = new Date(date.getFullYear(), date.getMonth() + months, 1);
  const lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
  return new Date(target.getFullYear(), target.getMonth(), Math.min(date.getDate(), lastDay));
}

/**
 * The age on a given day: whole months counted from the birthday, then the days
 * left over. Null for a date of birth that cannot be read, or one after `at`.
 */
export function ageAt(
  dateOfBirth: string | Date | null | undefined,
  at: string | Date = new Date(),
): AgeParts | null {
  const born = birthDay(dateOfBirth);
  const on = localDay(at);
  if (!born || !on) return null;

  let months = (on.getFullYear() - born.getFullYear()) * 12 + (on.getMonth() - born.getMonth());
  let lastMonthDay = addMonths(born, months);
  if (lastMonthDay > on) lastMonthDay = addMonths(born, --months);
  if (months < 0) return null;

  return {
    years: Math.floor(months / 12),
    months: months % 12,
    // Rounded: across a daylight-saving change one local day is 23 or 25 hours.
    days: Math.round((on.getTime() - lastMonthDay.getTime()) / DAY_MS),
  };
}

/** The date of birth an age stands for, counted back from `at`. A blank part counts as none. */
export function dateOfBirthFor(age: TypedAge, at: string | Date = new Date()): Date | null {
  const on = localDay(at);
  if (!on) return null;
  const whole = (value: unknown) => {
    const count = Number(value);
    return Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
  };
  const monthsBack = addMonths(on, -(whole(age.years) * 12 + whole(age.months)));
  return new Date(monthsBack.getFullYear(), monthsBack.getMonth(), monthsBack.getDate() - whole(age.days));
}

/** `yyyy-MM-dd` in local time — what the date picker writes, and the API reads as that day. */
export function isoDay(date: Date): string {
  const pad = (value: number, width = 2) => String(value).padStart(width, '0');
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The patient's age ON THE VISIT, formatted — in place of the date of birth, so
 * a report reprinted next year prints what it printed the day it was issued.
 * '' when the date of birth cannot be read.
 */
export function ageOnVisit(
  dateOfBirth: string | Date | null | undefined,
  visitedAt: string | Date | null | undefined,
  language: ReportLanguage,
): string {
  const age = ageAt(dateOfBirth, visitedAt || new Date());
  return age ? formatAge(age, language) : '';
}

/** Each unit's word for one, and for many. */
const AGE_UNITS: Record<ReportLanguage, Record<keyof AgeParts, [one: string, many: string]>> = {
  en: { years: ['year', 'years'], months: ['month', 'months'], days: ['day', 'days'] },
  ar: { years: ['سنة', 'سنوات'], months: ['شهر', 'أشهر'], days: ['يوم', 'أيام'] },
};

/** After a numeral Arabic takes the plural from three to ten and the singular otherwise. */
function unitWord(language: ReportLanguage, unit: keyof AgeParts, count: number): string {
  const [one, many] = AGE_UNITS[language][unit];
  if (language === 'ar') return count >= 3 && count <= 10 ? many : one;
  return count === 1 ? one : many;
}

/**
 * "36 years" / "36 سنة" from the first birthday on: past a year, months and days
 * are noise on a report. Under a year, where they are the age, every part that is
 * not zero — "4 months 1 day", "5 days" — and "0 days" on the day of birth.
 */
export function formatAge(age: AgeParts, language: ReportLanguage = 'en'): string {
  if (age.years >= 1) return `${age.years} ${unitWord(language, 'years', age.years)}`;
  const parts = (['months', 'days'] as const)
    .filter((unit) => age[unit] > 0)
    .map((unit) => `${age[unit]} ${unitWord(language, unit, age[unit])}`);
  return parts.length ? parts.join(' ') : `0 ${unitWord(language, 'days', 0)}`;
}
