/**
 * Local calendar days.
 *
 * A meal belongs to the user's LOCAL day. The trap is
 * `toISOString().slice(0, 10)`: it is the UTC date, so in Cairo (UTC+2/+3)
 * everything logged before 02:00–03:00 lands on yesterday, and west of
 * Greenwich everything eaten in the evening lands on tomorrow. Every key here
 * is built from the local components instead, and parsed back at local
 * midnight.
 */

const pad = (n: number): string => String(n).padStart(2, '0');

/** `2026-09-27` for the local day `date` falls on. */
export function localDateKey(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Local midnight of a key. */
export function parseDateKey(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m ?? 1) - 1, d ?? 1);
}

/** The key `days` calendar days from `key`, across month ends and DST changes. */
export function addDays(key: string, days: number): string {
  const date = parseDateKey(key);
  date.setDate(date.getDate() + days);
  return localDateKey(date);
}
