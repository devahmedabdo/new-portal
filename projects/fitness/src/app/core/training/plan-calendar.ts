/**
 * The weekly plan as an iCalendar (`.ics`) file — so the phone's own calendar
 * says "bench and squats today" without the app being opened.
 *
 * One ALL-DAY event per training weekday, repeating weekly from its next
 * occurrence: the plan has no times, and inventing 18:00 would put a wrong
 * hour in someone's calendar. Each event's UID is fixed per weekday, so adding
 * the file again after the plan changes updates the events in calendars that
 * honour UIDs instead of doubling them. Pure, and tested as text.
 */
import { addDays, localDateKey, parseDateKey } from '../dates';
import { Weekday } from '../models';

export interface CalendarDay {
  weekday: Weekday;
  /** The event's title. */
  title: string;
  /** Its description, one exercise a line. */
  lines: readonly string[];
}

/** `from` is the local day key the events start from — each on its weekday's first date on or after it. */
export function planCalendar(days: readonly CalendarDay[], from: string = localDateKey(), now: Date = new Date()): string {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
  const events = days.flatMap((day) => {
    const start = addDays(from, (day.weekday - parseDateKey(from).getDay() + 7) % 7);
    return [
      'BEGIN:VEVENT',
      `UID:fitness-plan-${day.weekday}@fitness.app`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${dateValue(start)}`,
      `DTEND;VALUE=DATE:${dateValue(addDays(start, 1))}`,
      'RRULE:FREQ=WEEKLY',
      `SUMMARY:${escapeText(day.title)}`,
      `DESCRIPTION:${escapeText(day.lines.join('\n'))}`,
      // All-day reminders that do not mark the whole day busy.
      'TRANSP:TRANSPARENT',
      'END:VEVENT',
    ];
  });
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Fitness//Weekly plan//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH', ...events, 'END:VCALENDAR'];
  return lines.map(fold).join('\r\n') + '\r\n';
}

/** `20261010` — a DATE value is the local calendar day, with no zone to shift it. */
const dateValue = (key: string): string => key.replace(/-/g, '');

/** Backslashes, semicolons, commas and newlines are syntax in a TEXT value. */
const escapeText = (text: string): string => text.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/**
 * Lines are at most 75 OCTETS, continued on the next line after a space —
 * octets, not characters: an Arabic letter is two in UTF-8, and a line cut by
 * characters would run over and be refused by a strict reader.
 */
export function fold(line: string): string {
  const encoder = new TextEncoder();
  const parts: string[] = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const bytes = encoder.encode(char).length;
    // The first line has 75 octets; each continuation one fewer, for its leading space.
    if (size + bytes > (parts.length ? 74 : 75)) {
      parts.push(current);
      current = '';
      size = 0;
    }
    current += char;
    size += bytes;
  }
  parts.push(current);
  return parts.join('\r\n ');
}
