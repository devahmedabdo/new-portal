import { InjectionToken, Injector, Provider, inject, runInInjectionContext } from '@angular/core';


/**
 * Empty-state capability: declare what a list shows when it has no rows,
 * instead of the bare "No data" line. Two distinct, configurable views:
 *
 *   provideDataTable({
 *     …,
 *     emptyState: {
 *       // No data at all (no search/filter applied) — onboard the user.
 *       empty: {
 *         illustration: 'box',
 *         titleKey: 'inventory.materials.emptyTitle',
 *         descriptionKey: 'inventory.materials.emptyHint',
 *         actions: [
 *           { labelKey: 'common.add', icon: 'plus', variant: 'primary',
 *             run: () => inject(Router).navigate(['new']) },
 *           { labelKey: 'inventory.materials.howToAdd', icon: 'info',
 *             run: () => inject(HelpService).open('materials') },
 *         ],
 *       },
 *       // Search/filters returned nothing — a reset button is added by
 *       // default, so `filtered` can be omitted entirely.
 *       filtered: { titleKey: 'inventory.materials.noMatch' },
 *     },
 *   })
 *
 * The data-table picks `empty` vs `filtered` from the store's query (any
 * committed search/filter ⇒ filtered) and supplies sensible defaults for
 * either view (generic copy, illustration, and a reset action for the
 * filtered case) so a table self-serves even with no config.
 *
 * Action `run` callbacks fire in the page's injection context, so `inject()`
 * works directly inside them (mirroring `fetch` / `onRowClick`).
 */
export interface EmptyStateAction {
  /** Button label — a transloco key. */
  labelKey: string;
  /** Optional leading icon. */
  icon?: string;
  /** Visual weight: brand fill vs outline. Default `'secondary'`. */
  variant?: 'primary' | 'secondary';
  /** Fill colour for a `'primary'` button. Default `'brand'`. */
  tone?: 'brand' | 'success';
  /** Permission key — the button is hidden unless the user holds it. */
  perm?: string;
  /** Runs in the page's injection context on click — `inject()` works inside. */
  run: () => void;
}

/** Small pill tone above the title. */
export type EmptyStateTone = 'brand' | 'success' | 'warning' | 'neutral';

/** A single empty-state view (one of the two `EmptyStateConfig` slots). */
export interface EmptyStateView {
  /** Pill above the title (transloco key) — e.g. a "Filtered view" marker. */
  badgeKey?: string;
  /** Optional leading icon inside the pill. */
  badgeIcon?: string;
  /** Pill tone. Default `'brand'`. */
  badgeTone?: EmptyStateTone;
  /** Heading (transloco key). */
  titleKey?: string;
  /** Sub-text under the title (transloco key). */
  descriptionKey?: string;
  /** Illustration drawn beside the text. */
  illustration?: EmptyStateIllustration;
  /** Call-to-action buttons, rendered in order. */
  actions?: readonly EmptyStateAction[];
}

/** Built-in illustrations (kept small on purpose — grows as needed). */
export type EmptyStateIllustration = 'box' | 'search' | 'none';

/** Everything a list declares for its no-rows states. */
export interface EmptyStateConfig {
  /** No data at all (no search/filter applied) — the onboarding view. */
  empty?: EmptyStateView;
  /** Search/filters returned nothing — a reset action is added by default. */
  filtered?: EmptyStateView;
}

/** DI handle for the page's empty-state config — DataTable self-serves from it. */
export const EmptyStateProvider = new InjectionToken<EmptyStateConfig>('EmptyStateProvider');

/** Declare a data table's empty states entirely in `providers`. */
export function provideEmptyState(config: EmptyStateConfig): Provider[] {
  return [
    {
      provide: EmptyStateProvider,
      useFactory: (): EmptyStateConfig => {
        const injector = inject(Injector);
        const bind = (view?: EmptyStateView): EmptyStateView | undefined =>
          view && {
            ...view,
            actions: view.actions?.map((action) => ({
              ...action,
              run: () => runInInjectionContext(injector, action.run),
            })),
          };
        return { empty: bind(config.empty), filtered: bind(config.filtered) };
      },
    },
  ];
}
