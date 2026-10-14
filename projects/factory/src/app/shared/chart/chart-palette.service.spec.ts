import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ThemeService } from '@space/core-bootstrap';
import { beforeEach, describe, expect, it } from 'vitest';

import { ChartPaletteService } from './chart-palette.service';

/**
 * The palette follows the theme.
 *
 * This is the test the bug it replaces did not have. `axisLabels()` read the
 * ink token once, when a chart's options object was built, and
 * `ThemeService.set()` toggles `.dark` with no reload — so every chart in the
 * app kept the previous theme's grey and nothing anywhere failed. A screenshot
 * would not show it either: the chart looks fine, in the wrong colour.
 */

/**
 * A stand-in for the real service, which writes to storage on `set()`.
 *
 * `mode` is a real `signal`, not a plain function returning a value — and that
 * is not a detail. The service under test reads it inside a `computed`, so a
 * non-reactive stub leaves the palette frozen: the fake would reproduce the
 * exact bug being tested, and the test would be catching its own scaffolding
 * rather than the code. It failed that way once before this comment existed.
 */
class FakeTheme {
  private readonly _mode = signal<'light' | 'dark' | 'system'>('light');
  readonly mode = this._mode.asReadonly();

  /** Mirrors `applyTheme()`: the class on <html> is where the truth lives. */
  set(mode: 'light' | 'dark' | 'system'): void {
    this._mode.set(mode);
    document.documentElement.classList.toggle('dark', mode === 'dark');
  }
}

function setUp() {
  document.documentElement.classList.remove('dark');
  document.documentElement.removeAttribute('style');
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      { provide: ThemeService, useClass: FakeTheme },
    ],
  });
  return {
    theme: TestBed.inject(ThemeService) as unknown as FakeTheme,
    palette: TestBed.inject(ChartPaletteService),
  };
}

describe('the chart palette follows the theme', () => {
  beforeEach(() => document.documentElement.classList.remove('dark'));

  it('reports a LIGHT tooltip on a light page', () => {
    const { palette } = setUp();
    expect(palette.palette().tooltip).toBe('light');
  });

  it('reports a DARK tooltip once the theme is dark', () => {
    /*
     * The half that was missing entirely: `tooltip.theme` was never set, so a
     * dark page rendered a white tooltip with white text in it.
     */
    const { theme, palette } = setUp();
    expect(palette.palette().tooltip).toBe('light');

    theme.set('dark');
    expect(palette.palette().tooltip).toBe('dark');
  });

  it('RECOMPUTES when the theme changes — the bug this replaces', () => {
    const { theme, palette } = setUp();
    const before = palette.palette();

    theme.set('dark');
    const after = palette.palette();

    // A fresh object, not the memoised one from before the switch. The old
    // code returned the same colours for ever once built.
    expect(after).not.toBe(before);
  });

  it('resolves ink, edge and every series colour to something paintable', () => {
    const { palette } = setUp();
    const p = palette.palette();

    // jsdom resolves no custom properties, so this exercises the FALLBACK
    // path — which is the one that matters: a chart must never be handed
    // `undefined` as a colour, because Apex renders those series invisible
    // rather than throwing.
    for (const [name, value] of Object.entries(p.series)) {
      expect(value, `series colour ${name}`).toBeTruthy();
      expect(value, `series colour ${name}`).not.toBe('undefined');
    }
    expect(p.ink).toBeTruthy();
    expect(p.edge).toBeTruthy();
    expect(p.inkStrong).toBeTruthy();
  });

  it('offers the six token families a chart may draw in', () => {
    const { palette } = setUp();
    // Names, not hexes — `tokens.css` ships brand overrides, and the constant
    // this replaces was a hardcoded `#007aff` that survived re-branding.
    expect(Object.keys(palette.seriesColors()).sort()).toEqual(
      ['error', 'neutral', 'primary', 'secondary', 'success', 'warning'],
    );
  });

  it('reads `isDark` off the class the theme actually applied', () => {
    /*
     * Not re-derived from `mode` + a media query. One source of truth, so it
     * cannot disagree with what the user is looking at — which is exactly how
     * the `'system'` case goes wrong.
     */
    const { theme, palette } = setUp();
    expect(palette.isDark()).toBe(false);
    theme.set('dark');
    expect(palette.isDark()).toBe(true);
  });
});
