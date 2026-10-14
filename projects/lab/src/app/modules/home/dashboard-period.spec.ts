import { describe, expect, it } from 'vitest';

import { presetWindow } from './dashboard-period';

/**
 * The windows are LOCAL midnights: the server cuts days in the zone it is
 * sent, so a window that started at UTC midnight would move a Cairo lab's
 * first two hours of every day onto the day before.
 */

// Wednesday 17 September 2026, mid-afternoon, local time.
const NOW = new Date(2026, 8, 17, 15, 40);
const local = (y: number, m: number, d: number) => new Date(y, m - 1, d);

describe('the dashboard presets', () => {
  it('make today local midnight → tomorrow’s, the end exclusive', () => {
    expect(presetWindow('today', NOW)).toEqual({ from: local(2026, 9, 17), to: local(2026, 9, 18) });
  });

  it('count the last N days including today', () => {
    expect(presetWindow('week', NOW)).toEqual({ from: local(2026, 9, 11), to: local(2026, 9, 18) });
    expect(presetWindow('month', NOW).from).toEqual(local(2026, 8, 19));
    expect(presetWindow('quarter', NOW).from).toEqual(local(2026, 6, 20));
  });

  it('run a calendar month from its first day', () => {
    expect(presetWindow('thisMonth', NOW)).toEqual({ from: local(2026, 9, 1), to: local(2026, 9, 18) });
    expect(presetWindow('lastMonth', NOW)).toEqual({ from: local(2026, 8, 1), to: local(2026, 9, 1) });
  });

  it('take last month across a year end', () => {
    expect(presetWindow('lastMonth', new Date(2027, 0, 5))).toEqual({ from: local(2026, 12, 1), to: local(2027, 1, 1) });
  });

  it('start the year on 1 January', () => {
    expect(presetWindow('thisYear', NOW)).toEqual({ from: local(2026, 1, 1), to: local(2026, 9, 18) });
  });
});
