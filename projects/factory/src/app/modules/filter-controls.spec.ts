import { describe, expect, it } from 'vitest';

/**
 * No filter field may be a bare `<sa-datepicker filterColumn>`.
 *
 * ## The bug this exists for
 *
 * `[filterColumn]` connects a control to the list's filter store three ways,
 * and a date picker is none of them. It looks for a control providing
 * `FILTER_CONTROL`, then an `sa-select` (through its value accessor), and
 * otherwise falls back to a native `(change)` listener that reads
 * `event.target.value`.
 *
 * `sa-datepicker` provides no `FILTER_CONTROL`, is not a select, and does not
 * emit a native `change` carrying a value on its host — so it lands in that
 * last branch and **nothing is ever written to the store**. The field renders,
 * the calendar opens, a date can be picked, Apply can be clicked, and the list
 * does not move. There is no error, in the console or anywhere else.
 *
 * It had spread to **eleven screens in this app** before anybody reported it,
 * which is the shape of a mistake that is copied rather than made: the field
 * looks exactly like a working one.
 *
 * The control that actually works is `<app-date-range-filter filterColumn>`,
 * which provides `FILTER_CONTROL`, brings the quick-pick pills, and emits
 * `{ from, to }` as ISO instants.
 *
 * ## Why a file scan and not a rendering test
 *
 * Because the failure is the ABSENCE of a binding. Rendering the page proves
 * nothing — the inert field renders perfectly. A test would have to drive the
 * calendar and then assert the query changed, once per screen, and the screens
 * that have not been written yet are the ones at risk.
 */

/**
 * Every template in the workspace, read at BUILD time.
 *
 * `import.meta.glob` rather than `node:fs`: this spec is compiled for the
 * browser target like the app is, so there is no filesystem at run time. Vite
 * inlines the matched files as strings instead, which also means a template
 * added tomorrow is picked up without touching this list.
 */
const TEMPLATES = (import.meta as any).glob('../../../../**/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

describe('filter fields are wired to controls that can report a value', () => {
  it('no screen filters with a bare sa-datepicker', () => {
    const offenders: string[] = [];

    for (const [path, html] of Object.entries(TEMPLATES)) {
      // Either attribute order, and tolerant of line breaks inside the tag.
      for (const tag of html.match(/<sa-datepicker\b[^>]*>/gs) ?? []) {
        if (/\bfilterColumn\b/.test(tag)) offenders.push(path.replace(/\\/g, '/'));
      }
    }

    expect(
      offenders,
      'These filter fields are inert — `sa-datepicker` cannot write to the ' +
        'filter store. Use `<app-date-range-filter filterColumn>` instead:\n' +
        offenders.join('\n'),
    ).toEqual([]);
  });

  it('finds the templates it claims to scan, so a passing run means something', () => {
    // A scan that silently walked an empty tree would pass forever. This is
    // the assertion that keeps the one above honest.
    const all = Object.keys(TEMPLATES);
    expect(all.length).toBeGreaterThan(50);
    expect(all.some((path) => path.includes('attendance-page.html'))).toBe(true);
  });
});
