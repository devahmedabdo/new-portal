import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { provideSpaceBootstrap } from '@space-core-bootstrap';
import { cacheInvalidationInterceptor, provideCache } from '@space-core-http';
import { PERMISSIONS_STORAGE_ADAPTER, PermissionsStore } from '@space-core-permissions';
import { TranslocoHttpLoader } from '@space-core-translate';
import { ar_EG, providePageHead, provideSaI18n } from '@space-ui/ui';

import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { EchoService } from './core/realtime/echo.service';
import { createPermissionsStorageAdapter } from './core/auth/session.store';
import { ApiService } from './core/http/api.service';
import { authTokenInterceptor } from './core/http/auth-token.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    // The session must be back before the router runs, or `authGuard` would
    // bounce an authenticated reload through the login screen.
    provideAppInitializer(() => inject(AuthService).restore()),
    provideAppInitializer(() => inject(PermissionsStore).hydrateFromStorage()),

    /*
     * Constructing it is what starts it: the service watches the session and
     * opens the channel once there is a signed-in user to open it for. It is
     * injected here because nothing else would ever ask for it — no component
     * reads from it, the notification badge simply updates.
     */
    provideAppInitializer(() => {
      inject(EchoService);
    }),
    {
      provide: PERMISSIONS_STORAGE_ADAPTER,
      useFactory: () => createPermissionsStorageAdapter(),
    },

    provideHttpClient(
      withInterceptors([
        // Outermost first: a successful write drops the lookup entries it
        // could have staled, the language headers are stamped on the way out,
        // errors are unwrapped on the way back, and the token interceptor sits
        // innermost so it sees the request last before it leaves.
        cacheInvalidationInterceptor,
        langInterceptor,
        errorInterceptor,
        authTokenInterceptor,
      ]),
    ),

    // Arabic-only portal: one bundle, no fallback chain, no switcher in the
    // header. The keys stay because the shared libs address their copy by key
    // (`labelKey`, `titleKey`), not by literal.
    provideTransloco({
      config: {
        availableLangs: ['ar'],
        defaultLang: 'ar',
        fallbackLang: 'ar',
        reRenderOnLangChange: false,
        prodMode: !isDevMode(),
      },
      loader: TranslocoHttpLoader,
    }),

    provideRouter(routes),
    // Pinned rather than following LangService — this app has one language.
    provideSaI18n(ar_EG),
    provideSpaceBootstrap(),

    // Dropdown sources for `<sa-select [api]="…">`. These are the API's
    // `select/*` endpoints: flat, already-localized arrays with no envelope.
    // `activites` is the API's spelling, not a typo on our side.
    provideCache(
      {
        api_urls: {
          users: 'select/users',
          roles: 'select/roles',
          sections: 'select/sections',
          plans: 'select/plans',
          'plans-newable': 'select/plans?newable=true',
          'plan-features': 'select/plans/features',
          activities: 'select/activites',
        },
      },
      ApiService,
    ),

    // Points the shared breadcrumb/title components at the router-tracked head,
    // so the shell can render them above whichever page is showing.
    providePageHead(),

    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
  ],
};
