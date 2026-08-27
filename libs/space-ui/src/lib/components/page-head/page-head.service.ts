import {
  Injectable,
  Provider,
  Signal,
  TemplateRef,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { BreadcrumbHost, BreadcrumbItem, BreadcrumbProvider } from '../breadcrumb/breadcrumb.provider';
import { filter, startWith } from 'rxjs';

/** What a route declares about its own head. */
export interface PageHeadData {
  /**
   * The static trail. The LAST crumb is also the page's `<h1>`, unless the page
   * names a record (see `dynamicLabel`) — so a route should stop one short of
   * the record on a detail screen.
   */
  crumbs: readonly BreadcrumbItem[];
  /** Transloco key for the line under the title. */
  descriptionKey?: string;
  /** Hide the trail on a page that is only one level deep. */
  showBreadcrumb?: boolean;
}

/** Route `data` key this service reads. */
const DATA_KEY = 'pageHead';

/**
 * Declare a page's head from the route:
 *
 *   {
 *     path: 'tickets',
 *     loadComponent: () => …,
 *     data: pageHead({ crumbs: [{ labelKey: 'hd.tickets.title', link: ['/tickets'] }] }),
 *   }
 *
 * `data` rather than `providers` on purpose. Route providers build an injector
 * for that route, and `<app-page-head>` lives in the SHELL — the parent route's
 * component, which sits above that injector and would resolve the token to
 * null. Route `data` is readable from anywhere via the router state, so the
 * head can be rendered once in the chrome instead of by every page.
 */
export function pageHead(data: PageHeadData): { [DATA_KEY]: PageHeadData } {
  return { [DATA_KEY]: data };
}

/**
 * The active page's head, tracked from the router.
 *
 * Implements `BreadcrumbHost`, so the shared `<sa-breadcrumb>` and
 * `<sa-page-title>` work against it unchanged — it is provided as
 * `BreadcrumbProvider` at the ROOT, which is what lets the shell render them.
 *
 * A page that loads a record still names its own trailing crumb the usual way:
 *
 *   inject(BreadcrumbProvider).dynamicLabel.set(`#${ticket.id}`)
 *
 * With no route-level provider in the way, that resolves to this service — the
 * same instance the shell is rendering.
 */
@Injectable({ providedIn: 'root' })
export class PageHeadService implements BreadcrumbHost {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);

  /** What the active route declared. Written only from the constructor. */
  private readonly data = signal<PageHeadData | null>(null);

  /**
   * The page-owned trailing crumb. Cleared on every navigation, so a detail
   * page's record name cannot bleed onto the next screen while its data is
   * still loading.
   */
  readonly dynamicLabel: WritableSignal<string | null> = signal<string | null>(null);

  /**
   * Buttons the active page contributed, via `<ng-template pageHeadActions>`.
   *
   * NOT cleared on navigation: the incoming page may register before the
   * outgoing one is destroyed, and clearing here would throw away what it just
   * set. `PageHeadActions` clears it on destroy, guarded by identity.
   */
  readonly actions: WritableSignal<TemplateRef<unknown> | null> = signal<TemplateRef<unknown> | null>(
    null,
  );

  readonly items: Signal<readonly BreadcrumbItem[]> = computed(
    () => this.data()?.crumbs ?? [],
  );

  readonly descriptionKey = computed(() => this.data()?.descriptionKey ?? null);
  readonly showBreadcrumb = computed(() => this.data()?.showBreadcrumb ?? true);

  readonly pageTitle = computed<string | null>(() => {
    const dynamic = this.dynamicLabel();
    if (dynamic) return dynamic;
    const crumbs = this.items();
    const last = crumbs[crumbs.length - 1];
    return last?.labelKey ?? last?.label ?? null;
  });

  readonly pageDescription = computed<string | null>(() => this.descriptionKey());

  constructor() {
    /*
     * Subscribed here rather than in a field initializer.
     *
     * `startWith` makes the first read happen SYNCHRONOUSLY at subscribe time.
     * From a field initializer that lands mid-construction, before the fields
     * declared below it exist — so the reset below threw on an undefined
     * `dynamicLabel`. The constructor runs after every field is assigned.
     */
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        startWith(null),
        takeUntilDestroyed(),
      )
      .subscribe(() => this.read());
  }

  /** Re-read on every completed navigation, plus once for the initial URL. */
  private read(): void {
    let route = this.route;
    while (route.firstChild) route = route.firstChild;

    // A navigation always replaces the record name; the new page sets its own.
    this.dynamicLabel.set(null);
    this.data.set((route.snapshot.data[DATA_KEY] as PageHeadData | undefined) ?? null);
  }
}

/**
 * Wires the shared breadcrumb/title components to the router-tracked head.
 * Root-level, so the shell can render them above the routed page.
 */
export function providePageHead(): Provider[] {
  return [{ provide: BreadcrumbProvider, useExisting: PageHeadService }];
}
