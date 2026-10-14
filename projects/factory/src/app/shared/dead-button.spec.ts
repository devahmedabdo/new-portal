/// <reference types="vite/client" />
import { describe, expect, it } from 'vitest';

/**
 * No `sa-btn` combines `routerLink` with a `stopPropagation()` on its click.
 *
 * ## The dead button
 *
 * `sa-btn` renders an inner `<button>` and emits the **real DOM MouseEvent**
 * through its `(clicked)` output. `RouterLink` attaches to the HOST element and
 * only fires when that click bubbles up to it.
 *
 * So a row-action button written like this:
 *
 * ```html
 * <sa-btn routerLink="/somewhere" (clicked)="$event.stopPropagation()"></sa-btn>
 * ```
 *
 * renders correctly, shows its tooltip, highlights on hover — and **does
 * nothing at all**, because the `stopPropagation()` that keeps the table's own
 * `(rowClick)` from firing underneath also stops the event ever reaching the
 * directive that would navigate.
 *
 * Nothing catches it: it compiles, it type-checks, it passes a smoke render,
 * and the only symptom is a user clicking a button repeatedly. Two shipped this
 * way — "record a run" on production orders and "trace" on stock lots — and
 * both were reported as "the button does nothing".
 *
 * ## The fix, and why it is not "remove the stopPropagation"
 *
 * The row genuinely needs it: without it, clicking the button ALSO opens the
 * row. So the navigation moves into the handler:
 *
 * ```html
 * <sa-btn (clicked)="$event.stopPropagation(); openThing(row)"></sa-btn>
 * ```
 *
 * A plain `routerLink` with no `stopPropagation` is fine and common — toolbar
 * buttons all over the app use it — which is why this checks for the
 * COMBINATION rather than banning either.
 */

const TEMPLATES = import.meta.glob('../**/*.html', {
  query: '?raw',
  import: 'default',
  eager: true,
}) as Record<string, string>;

/** Every `<sa-btn …>` opening tag in the app, with the file it came from. */
function buttons(): { file: string; tag: string }[] {
  const found: { file: string; tag: string }[] = [];

  for (const [file, html] of Object.entries(TEMPLATES)) {
    // The opening tag only — attributes cannot span past the first `>`.
    for (const match of html.matchAll(/<sa-btn\b[^>]*>/g)) {
      found.push({ file, tag: match[0] });
    }
  }

  return found;
}

describe('no sa-btn is silently dead', () => {
  it('finds the buttons at all', () => {
    /*
     * A positive control. If the glob or the pattern stopped matching, the real
     * assertion below would pass while checking nothing — which is exactly the
     * failure this file exists to catch, so it must not be its own failure.
     */
    expect(buttons().length).toBeGreaterThan(50);
  });

  it('never combines routerLink with stopPropagation on the same button', () => {
    const dead = buttons()
      .filter(
        ({ tag }) => /\brouterLink\b/.test(tag) && /stopPropagation/.test(tag),
      )
      .map(
        ({ file, tag }) =>
          `${file}\n    ${tag.replace(/\s+/g, ' ').slice(0, 120)}`,
      );

    expect(dead).toEqual([]);
  });
});
