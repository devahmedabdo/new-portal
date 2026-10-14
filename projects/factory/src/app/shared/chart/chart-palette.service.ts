import {
  DestroyRef,
  Injectable,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ThemeService } from '@space/core-bootstrap';

/** The colours a chart needs, read from the design tokens. */
export interface ChartPalette {
  /** Axis and legend text. */
  ink: string;
  /** Grid lines and the chart's own borders. */
  edge: string;
  /** Headline text, for a donut's centre total. */
  inkStrong: string;
  /** Series colours, in the order a multi-series chart consumes them. */
  series: Record<ChartSeriesColor, string>;
  /** What ApexCharts should call its tooltip theme. */
  tooltip: 'light' | 'dark';
}

/** Token families a chart may draw a series in. Names, never hexes. */
export type ChartSeriesColor =
  | 'primary'
  | 'success'
  | 'warning'
  | 'error'
  | 'secondary'
  | 'neutral';

const SERIES_COLORS: readonly ChartSeriesColor[] = [
  'primary',
  'success',
  'warning',
  'error',
  'secondary',
  'neutral',
];

/**
 * The one place a chart learns what colour anything is.
 *
 * ## It exists because charts were printing the previous theme's ink
 *
 * The code this replaces read `--color-ink-secondary` through
 * `getComputedStyle` **once, when the options object was built**, and
 * `ThemeService.set()` toggles `.dark` on `<html>` with **no reload**. So every
 * chart in the app kept the old grey after a theme switch until something else
 * happened to rebuild it. The tooltip was worse: `tooltip.theme` was never set
 * at all, so a dark page got a white-on-white tooltip.
 *
 * ## `mode()` alone is not enough, and that is the subtle half
 *
 * `ThemeService.mode` can be `'system'`, and `applyTheme()` resolves that
 * through `matchMedia`. When the operating system flips to dark while the app
 * is on `'system'`, the `.dark` class changes and **no signal moves** — so a
 * service that depended on `mode()` alone would reproduce exactly the bug it
 * was written to fix, for precisely the users who never touch the theme menu.
 * Hence the media-query listener beside it.
 *
 * ## One service, not one read per chart
 *
 * `getComputedStyle(documentElement)` forces a style recalculation. Six charts
 * on a dashboard each doing their own would be six forced reflows per theme
 * change. This is `providedIn: 'root'`, reads once, and every chart shares the
 * result — which is also what lets a chart document be built by
 * `PrintService`'s root injector.
 *
 * ## Tokens, never hexes
 *
 * `tokens.css` ships brand overrides — `--color-primary-500` is a different
 * colour on a re-branded installation. The constant this replaces was a
 * hardcoded `#007aff`, so those installations charted in a colour that appeared
 * nowhere else on their screen.
 */
@Injectable({ providedIn: 'root' })
export class ChartPaletteService {
  private readonly theme = inject(ThemeService);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Bumped whenever the resolved theme changes, by either route.
   *
   * A counter rather than a boolean: the `computed` below only needs to know
   * that *something* moved, and a counter cannot be accidentally equal to its
   * previous value the way `false === false` can.
   */
  private readonly revision = signal(0);

  constructor() {
    const media =
      typeof window !== 'undefined' && window.matchMedia
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null;

    // The OS half. See the class note — this is the `'system'` case, where the
    // class on <html> changes and no Angular signal does.
    const onSystemChange = () => this.revision.update((n) => n + 1);
    media?.addEventListener('change', onSystemChange);
    this.destroyRef.onDestroy(() =>
      media?.removeEventListener('change', onSystemChange),
    );
  }

  /**
   * The current palette.
   *
   * Depends on `theme.mode()` **and** `revision()`, so it recomputes on an
   * explicit switch and on an OS-level one. Read lazily, so the first read
   * happens after the app has painted and the tokens resolve.
   */
  readonly palette = computed<ChartPalette>(() => {
    // Both dependencies are read, not used — the values come from the DOM,
    // which is the only place the resolved theme actually lives.
    this.theme.mode();
    this.revision();
    return this.read();
  });

  /** Convenience for the many callers that only want the series colours. */
  readonly seriesColors = computed(() => this.palette().series);

  /**
   * Whether the resolved theme is dark **right now**.
   *
   * Read off the class the theme actually applied, rather than re-deriving it
   * from `mode` plus a media query — one source of truth, and it cannot
   * disagree with what the user is looking at.
   */
  isDark(): boolean {
    return (
      typeof document !== 'undefined' &&
      document.documentElement.classList.contains('dark')
    );
  }

  /** One `getComputedStyle` per theme change, for every chart on the page. */
  private read(): ChartPalette {
    const fallback: ChartPalette = {
      ink: '#737373',
      edge: '#e5e5e5',
      inkStrong: '#171717',
      series: {
        primary: '#00bc71',
        success: '#007aff',
        warning: '#f59e0b',
        error: '#ef4444',
        secondary: '#8b5cf6',
        neutral: '#737373',
      },
      tooltip: 'light',
    };

    if (typeof document === 'undefined') return fallback;

    const styles = getComputedStyle(document.documentElement);
    const token = (name: string, or: string) =>
      styles.getPropertyValue(name).trim() || or;

    return {
      ink: token('--color-ink-secondary', fallback.ink),
      edge: token('--color-edge', fallback.edge),
      inkStrong: token('--color-ink', fallback.inkStrong),
      series: Object.fromEntries(
        SERIES_COLORS.map((name) => [
          name,
          token(`--color-${name}-500`, fallback.series[name]),
        ]),
      ) as Record<ChartSeriesColor, string>,
      tooltip: this.isDark() ? 'dark' : 'light',
    };
  }
}
