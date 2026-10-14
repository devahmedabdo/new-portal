import { describe, expect, it } from 'vitest';

import { addDays, localDateKey, parseDateKey } from './dates';

describe('local calendar days', () => {
  it('keys a late-night meal to the LOCAL day, not the UTC one', () => {
    // 23:30 local. In any zone east of Greenwich, toISOString() would already
    // say tomorrow — the bug this module exists to avoid.
    const lateNight = new Date(2026, 8, 27, 23, 30);
    expect(localDateKey(lateNight)).toBe('2026-09-27');

    const justAfterMidnight = new Date(2026, 8, 28, 0, 15);
    expect(localDateKey(justAfterMidnight)).toBe('2026-09-28');
  });

  it('parses a key back to local midnight', () => {
    const date = parseDateKey('2026-09-27');
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 8, 27, 0]);
    expect(localDateKey(parseDateKey('2026-01-05'))).toBe('2026-01-05');
  });

  it('steps across month ends, year ends and leap days', () => {
    expect(addDays('2026-09-30', 1)).toBe('2026-10-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
  });
});
