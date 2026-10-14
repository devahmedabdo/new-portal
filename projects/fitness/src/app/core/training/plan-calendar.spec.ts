import { describe, expect, it } from 'vitest';

import { fold, planCalendar } from './plan-calendar';

const NOW = new Date(Date.UTC(2026, 9, 7, 9, 30, 15));

/** The file's lines with folding undone, as a calendar reads them. */
const unfolded = (ics: string) => ics.replace(/\r\n /g, '').split('\r\n');

describe('the plan as a calendar file', () => {
  // 2026-10-07 is a Wednesday.
  const ics = planCalendar(
    [
      { weekday: 6, title: 'Workout — 2 exercises', lines: ['Barbell Bench Press: 60×12 · 70×10 RIR 1', 'Barbell Full Squat: 80×10'] },
      { weekday: 3, title: 'Workout, legs; heavy', lines: ['Push Up: 20'] },
    ],
    '2026-10-07',
    NOW,
  );
  const lines = unfolded(ics);

  it('is one weekly, all-day event per training day', () => {
    expect(lines[0]).toBe('BEGIN:VCALENDAR');
    expect(lines.filter((line) => line === 'BEGIN:VEVENT')).toHaveLength(2);
    expect(lines.filter((line) => line === 'RRULE:FREQ=WEEKLY')).toHaveLength(2);
    expect(ics.endsWith('END:VCALENDAR\r\n')).toBe(true);
  });

  it("starts each on its weekday's next date — today when it is today", () => {
    expect(lines).toContain('DTSTART;VALUE=DATE:20261010');
    expect(lines).toContain('DTEND;VALUE=DATE:20261011');
    expect(lines).toContain('DTSTART;VALUE=DATE:20261007');
  });

  it('keeps one UID per weekday, so adding it again updates rather than doubles', () => {
    expect(lines).toContain('UID:fitness-plan-6@fitness.app');
    expect(lines).toContain('DTSTAMP:20261007T093015Z');
  });

  it('escapes the characters that are syntax, and puts each exercise on its own line', () => {
    expect(lines).toContain('SUMMARY:Workout\\, legs\\; heavy');
    expect(lines).toContain('DESCRIPTION:Barbell Bench Press: 60×12 · 70×10 RIR 1\\nBarbell Full Squat: 80×10');
  });

  it('folds long lines at 75 octets, counting an Arabic letter as two', () => {
    const folded = fold('SUMMARY:' + 'تمرين '.repeat(20));
    const encoder = new TextEncoder();
    const parts = folded.split('\r\n');
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((part) => encoder.encode(part).length <= 75)).toBe(true);
    expect(parts.slice(1).every((part) => part.startsWith(' '))).toBe(true);
    expect(folded.replace(/\r\n /g, '')).toBe('SUMMARY:' + 'تمرين '.repeat(20));
    expect(fold('SHORT')).toBe('SHORT');
  });
});
