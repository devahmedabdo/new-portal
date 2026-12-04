import { NavigationCancel, NavigationEnd, NavigationStart } from '@angular/router';
import { Subject } from 'rxjs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { NAVIGATION_SHOW_AFTER_MS, navigationInProgress } from './navigation-progress';

/** Entering a screen — mostly its code downloading — is shown, but only when it takes a while. */
describe('a navigation on its way', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function watch() {
    const events = new Subject<unknown>();
    const seen: boolean[] = [];
    navigationInProgress(events).subscribe((value) => seen.push(value));
    return { events, seen };
  }

  it('shows after a moment, and stops when the screen arrives', () => {
    const { events, seen } = watch();
    events.next(new NavigationStart(1, '/'));
    vi.advanceTimersByTime(NAVIGATION_SHOW_AFTER_MS - 1);
    expect(seen).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(seen).toEqual([true]);
    events.next(new NavigationEnd(1, '/', '/'));
    expect(seen).toEqual([true, false]);
  });

  it('never shows a fast one — no flicker', () => {
    const { events, seen } = watch();
    events.next(new NavigationStart(1, '/visits'));
    vi.advanceTimersByTime(NAVIGATION_SHOW_AFTER_MS / 2);
    events.next(new NavigationEnd(1, '/visits', '/visits'));
    vi.advanceTimersByTime(NAVIGATION_SHOW_AFTER_MS * 2);
    expect(seen).not.toContain(true);
  });

  it('stops on a cancelled one too (a guard said no)', () => {
    const { events, seen } = watch();
    events.next(new NavigationStart(1, '/roles'));
    vi.advanceTimersByTime(NAVIGATION_SHOW_AFTER_MS);
    events.next(new NavigationCancel(1, '/roles', 'guard'));
    expect(seen.at(-1)).toBe(false);
  });
});
