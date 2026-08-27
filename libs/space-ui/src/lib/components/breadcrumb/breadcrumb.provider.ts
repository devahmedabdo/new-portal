import { InjectionToken, Provider, Signal, WritableSignal, computed, signal } from '@angular/core';

export interface BreadcrumbItem {
  labelKey?: string;   // translation key, for static crumbs
  label?: string;      // literal text, for dynamic crumbs (e.g. product name)
  link?: string[];      // omit on the last/current crumb
}

export interface BreadcrumbHost {
  /** Static crumbs, set once by the route (e.g. Settings > Products). */
  readonly items: Signal<readonly BreadcrumbItem[]>;
  /** What the page's <h1> should show — same source as the last crumb. */
  readonly pageTitle?: Signal<string | null>;
  readonly pageDescription?: Signal<string | null>;

  /** The trailing, page-owned crumb — entity pages call `.set()` once loaded. */
  readonly dynamicLabel: WritableSignal<string | null>;
}

export const BreadcrumbProvider = new InjectionToken<BreadcrumbHost>('BreadcrumbProvider');

/**
 * Declare in a route's `providers` (or the page component's), e.g.:
 *
 *   providers: [provideBreadcrumb([
 *     { labelKey: 'nav.settings', link: ['/settings'] },
 *     { labelKey: 'nav.products', link: ['/settings/products'] },
 *   ])]
 *
 * The entity page then injects BreadcrumbProvider and calls
 * `host.dynamicLabel.set(product.name)` once the record loads — the
 * breadcrumb component appends it as the final, non-linked crumb.
 */
export function provideBreadcrumb(items: readonly BreadcrumbItem[]): Provider {
  return {
    provide: BreadcrumbProvider,
    useFactory: (): BreadcrumbHost => {
      const dynamicLabel = signal<string | null>(null);
      const last = items[items.length - 1];

      return {
        items: signal(items),
        dynamicLabel,
        pageTitle: computed(() => {
          const dynamic = dynamicLabel();
          if (dynamic) return dynamic;
          return last?.labelKey ? last.labelKey : (last?.label ?? null);
        }),
      };
    },
  };
}