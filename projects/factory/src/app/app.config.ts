import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { HttpInterceptorFn, provideHttpClient, withInterceptors } from '@angular/common/http';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideTransloco } from '@jsverse/transloco';
import { TranslocoHttpLoader } from '@space/core-translate';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { cacheInvalidationInterceptor, provideCache } from '@space/core-http';
import { PERMISSIONS_STORAGE_ADAPTER, PermissionsStore } from '@space/core-permissions';
import { ar_EG, providePageHead, provideSaI18n, provideChunkErrorRecovery } from '@space/ui';

import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { createPermissionsStorageAdapter } from './core/auth/session.store';
import { authTokenInterceptor } from './core/http/auth-token.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';
import { clientIdInterceptor } from './core/http/client-id';
import { ApiService } from './core/services/api.service';
import { DecimalPipe } from '@angular/common';

/**
 * Dropdown sources for `<sa-select [api]="…">`, keyed by the name a template
 * uses. Every ERP lookup endpoint returns `{ _id, label }` rows with the label
 * already localized from `x-lang`, capped at 50 rows server-side.
 *
 * EXPORTED so `app.config.spec.ts` can assert against the real value rather
 * than parsing this file. The first version of that guard read the source text
 * and passed with a key deliberately deleted — the build had cached the raw
 * import, so the test was checking a stale copy of the thing it was guarding.
 * A test that reads a VALUE cannot be stale.
 */
export const LOOKUP_API_URLS: Record<string, string> = {
  /*
   * EVERY `api` NAME A TEMPLATE USES MUST BE HERE.
   *
   * `CacheService.get_data` looks the name up in this map. A name that is
   * missing throws "No cache api url registered", which `sa-select`
   * catches into its `fetch_failed` output and nobody is listening to —
   * so the picker renders EMPTY, with no error, no console warning and no
   * failed request in the network tab. It reads as "there is no data"
   * rather than as a bug, which is how thirteen pickers across
   * production, maintenance, purchasing, sales, slitting and quality were
   * silently unusable at once.
   *
   * `app.config.spec.ts` now scans every template for `api="…"` and fails
   * on anything not registered here, because this is one more place that
   * quietly disables a feature when forgotten — the same family as the
   * permission catalogue, `ExportRepositoryRegistry` and
   * `resolveLookupConfig`.
   */

    // identity & HR
    roles: 'roles/lookup',
    users: 'users/lookup',
    departments: 'departments/lookup',
    sections: 'sections/lookup',
    positions: 'positions/lookup',
    shifts: 'shifts/lookup',
    employees: 'employees/lookup',
    'leave-types': 'leave-types/lookup',

    // inventory master data
    units: 'units/lookup',
    'item-categories': 'item-categories/lookup',
    items: 'items/lookup',
    warehouses: 'warehouses/lookup',
    'stock-lots': 'stock-lots/lookup',

    // manufacturing setup
    'production-lines': 'production-lines/lookup',
    machines: 'machines/lookup',
    'production-stages': 'production-stages/lookup',
    // The inspection sheet names the shift that made the reel — provenance,
    // not a requirement, but the picker still needs a list to name.
    'production-runs': 'production-runs/lookup',
    'waste-types': 'waste-types/lookup',
    'quality-parameters': 'quality-parameters/lookup',

    // execution
    'production-orders': 'production-orders/lookup',
    /*
     * The receipt form's order picker.
     *
     * Registered unscoped, and narrowed per supplier at the call site with
     * `[extra_url]="'?partnerId=' + …"`. That is the DYNAMIC half of the scoping
     * rule: a registered url is one string, so a scope that changes with the
     * form cannot live here — but it can ride on `extra_url` now that
     * `CacheService` joins fragments properly, and the cache keys on
     * `name + params`, so each supplier gets its own entry rather than
     * overwriting the last one's.
     *
     * The endpoint already limits itself to orders that can still take a
     * delivery, so the supplier is the only scope this adds.
     */
    'purchase-orders': 'purchase-orders/lookup',
    'cutting-patterns': 'cutting-patterns/lookup',
    'downtime-reasons': 'downtime-reasons/lookup',
    'downtime-events': 'downtime-events/lookup',

    // trade
    /*
     * Three lists over one endpoint, because the scope is the picker's whole
     * point.
     *
     * A sales order that offers a supplier — or a purchase order that offers a
     * customer — is a pick the save then refuses, so the narrowing has to
     * happen before the list is drawn. All twelve former `api="partners"`
     * pickers were CUSTOMER pickers; the unscoped name was a missing filter.
     *
     * `partner` survives for the one case that genuinely spans both sides: an
     * expense is "paid to bodies that are not suppliers and never will be", so
     * scoping it would hide the very rows it needs.
     *
     * `isSupplier` and `isCustomer` are both in the partner repository's
     * `allowed_filter_fields`, so the server really narrows — verified against
     * the live endpoint, which answers 2 partners unfiltered and 1 for each
     * flag. A filter the server did not allow would be silently dropped and
     * every row returned, which is exactly the failure this prevents.
     *
     * The query rides on the url, which is safe now that `CacheService` joins
     * fragments with `&` rather than concatenating a second `?` onto the first.
     */
    partner: 'partners/lookup',
    supplier: 'partners/lookup?isSupplier=true',
    customer: 'partners/lookup?isCustomer=true',
    'sales-orders': 'sales-orders/lookup',
    'delivery-notes': 'delivery-notes/lookup',
    // accounting
    accounts: 'accounts/lookup',
    'expense-categories': 'expense-categories/lookup',
    // ACTIVE codes only, and each row carries its rate and its side — the
    // invoice forms compute the tax from `meta` rather than asking again.
    'tax-codes': 'tax-codes/lookup',
    // Active tills and banks only — the server scopes it, so a picker can never
    // offer one the save would refuse with `treasuryAccountInactive`.
    'treasury-accounts': 'treasury-accounts/lookup',
};

/**
 * The interceptor chain, outermost first.
 *
 * A successful write drops the lookups it could have staled, language is
 * stamped on the way out, errors are unwrapped on the way back, and the token
 * interceptor sits innermost so its refresh-and-retry sees the raw 401.
 *
 * `cacheInvalidationInterceptor` has to be OUTERMOST so it sees the final
 * outcome of the chain rather than an attempt the token interceptor went on to
 * retry.
 *
 * EXPORTED for the same reason `LOOKUP_API_URLS` is: it was registered in
 * `dashboard` and `portal` and missing here, and nothing failed. Every lookup
 * this app serves is cached for the session, so adding an item left every item
 * picker offering the list it first fetched — including the screen the item had
 * just been created on. That reads as "the save did not work", and the
 * workaround people find is reloading the tab.
 *
 * A guard cannot see a value buried inside `provideHttpClient(...)`, so the
 * array is named and `app.config.spec.ts` asserts against the real one.
 */
export const HTTP_INTERCEPTORS_IN_ORDER: HttpInterceptorFn[] = [
  cacheInvalidationInterceptor,
  langInterceptor,
  // Names this tab on every call, so a document page can tell its own echo
  // from a change made elsewhere. See `CLIENT_ID`.
  clientIdInterceptor,
  errorInterceptor,
  authTokenInterceptor,
];

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    // The session must be back before the router runs, or `authGuard` would
    // bounce an authenticated reload through the login screen.
    provideAppInitializer(() => inject(AuthService).restore()),
    provideAppInitializer(() => inject(PermissionsStore).hydrateFromStorage()),
    {
      provide: PERMISSIONS_STORAGE_ADAPTER,
      useFactory: () => createPermissionsStorageAdapter(),
    },

    provideHttpClient(withInterceptors(HTTP_INTERCEPTORS_IN_ORDER)),

    provideTransloco({
      config: {
        availableLangs: ['ar', 'en'],
        defaultLang: 'ar',
        fallbackLang: 'en',
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),

    // A tab left open across a deploy asks for screens the server no longer has: say so, then reload.
    provideChunkErrorRecovery(),
    provideRouter(routes),
    // Binds the shared breadcrumb/title to the router, so the shell renders one
    // head for every screen from each route's `pageHead({ … })` data.
    providePageHead(),
    provideSaI18n(ar_EG),
    provideSpaceBootstrap(),

    // Dropdown sources for `<sa-select [api]="…">`. Every ERP lookup endpoint
    // returns `{ _id, label }` rows with the label already localized from
    // `x-lang`, capped at 50 rows server-side.
    provideCache(
      {
        api_urls: LOOKUP_API_URLS,
      },
      ApiService,
    ),
  DecimalPipe,
    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
  ],
};
