/**
 * Chart colours, by the job each one does — never picked per chart.
 *
 * Validated with the dataviz skill's six checks against this app's own
 * surfaces (panel white / neutral-900):
 *
 * - `SERIES` (categorical, identity) passes every gate in both modes on the
 *   adjacent pairlist. In light mode slots 3–5 sit under 3:1 on white, so a
 *   chart using them always carries visible labels or its table view.
 * - `ORDINAL` (a sequence: pending → collected → in progress → completed)
 *   passes the ordinal checks in both modes.
 * - `SEQUENTIAL` is the one-hue ramp for magnitude (the busy-hours heatmap).
 *
 * Colour follows the ENTITY: a series keeps its slot when a neighbour is
 * absent (a role without invoices:view does not repaint "collected").
 */
import { Signal, signal } from '@angular/core';

export const SERIES = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181'],
} as const;

export const ORDINAL = {
  light: ['#86b6ef', '#5598e7', '#2a78d6', '#184f95'],
  dark: ['#184f95', '#256abf', '#3987e5', '#86b6ef'],
} as const;

/** Light → dark in light mode; the anchor flips in dark mode, so "more" is always "more visible". */
export const SEQUENTIAL = {
  light: ['#cde2fb', '#9ec5f4', '#6da7ec', '#3987e5', '#256abf', '#184f95'],
  dark: ['#184f95', '#1c5cab', '#2a78d6', '#3987e5', '#6da7ec', '#9ec5f4'],
} as const;

/**
 * Recessive chrome: hairline grid one step off the surface, secondary ink for
 * axis text, primary ink for the few values a chart labels, and the panel the
 * tooltip floats on. The app's own tokens (panel / edge / ink), as hex, because
 * a canvas cannot read CSS variables.
 */
export const CHROME = {
  light: { surface: '#ffffff', grid: '#e5e5e5', text: '#737373', ink: '#171717', empty: '#f4f4f5', tooltip: '#ffffff' },
  dark: { surface: '#171717', grid: '#27272a', text: '#a3a3a3', ink: '#fafafa', empty: '#262626', tooltip: '#27272a' },
} as const;

/**
 * A meter's fill by severity — the accent while all is well, then the status
 * warning and critical steps — each on a track of its OWN hue, so the state
 * reads across the whole bar. Always shown with an icon and words beside it.
 */
export const METER = {
  light: {
    good: { fill: '#2a78d6', track: '#dbe9fb' },
    warning: { fill: '#fab219', track: '#fdefcc' },
    critical: { fill: '#d03b3b', track: '#f8dada' },
  },
  dark: {
    good: { fill: '#3987e5', track: '#17273c' },
    warning: { fill: '#fab219', track: '#3a2d0c' },
    critical: { fill: '#e66767', track: '#3b1a1a' },
  },
} as const;

/**
 * Payment methods in a FIXED order: a method's index is its `SERIES` slot,
 * whichever of the others are present — so "card" is the same colour on the
 * dashboard and on a patient's page.
 */
export const PAYMENT_METHOD_ORDER = ['cash', 'card', 'bank_transfer', 'insurance'] as const;

/** The visit pipeline in order: a status's index is its `ORDINAL` step, completed always the darkest. */
export const VISIT_PIPELINE = ['pending', 'sample_collected', 'in_progress', 'completed', 'delivered'] as const;

export type ChartMode = 'light' | 'dark';

/**
 * Whether the page is dark right now. The theme service can say "system",
 * so this reads the result instead — the `.dark` class the theme puts on
 * <html> — and follows it as it changes.
 */
export function darkModeSignal(): Signal<boolean> {
  const root = typeof document !== 'undefined' ? document.documentElement : null;
  const dark = signal(!!root?.classList.contains('dark'));
  if (root && typeof MutationObserver !== 'undefined') {
    new MutationObserver(() => dark.set(root.classList.contains('dark'))).observe(root, {
      attributes: true,
      attributeFilter: ['class'],
    });
  }
  return dark.asReadonly();
}
