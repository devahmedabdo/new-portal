import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideTransloco } from '@jsverse/transloco';
import { TranslocoHttpLoader } from '@space/core-translate';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { PERMISSIONS_STORAGE_ADAPTER, PermissionsStore } from '@space/core-permissions';
import { ar_EG, providePageHead, provideSaI18n, provideChunkErrorRecovery, provideErrorReporting } from '@space/ui';
import { provideCache } from '@space/core-http';

import { routes } from './app.routes';
import { AuthService } from './core/auth/auth.service';
import { createPermissionsStorageAdapter } from './core/auth/session.store';
import { authTokenInterceptor } from './core/http/auth-token.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';
import { ApiService } from './core/services/api.service';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    // The portal's own screen errors, with the platform's error reports.
    provideErrorReporting(() => {
      const api = inject(ApiService);
      return { endpoint: () => `${api.baseUrl}/client-errors` };
    }),

    // The session must be back before the router runs, or `authGuard` would
    // bounce an authenticated reload through the login screen.
    provideAppInitializer(() => inject(AuthService).restore()),
    provideAppInitializer(() => inject(PermissionsStore).hydrateFromStorage()),
    {
      provide: PERMISSIONS_STORAGE_ADAPTER,
      useFactory: () => createPermissionsStorageAdapter(),
    },

    provideHttpClient(
      withInterceptors([
        // Outermost first: language is stamped on the way out, errors are
        // unwrapped on the way back, and the token interceptor sits innermost so
        // its refresh-and-retry sees the raw 401.
        langInterceptor,
        errorInterceptor,
        authTokenInterceptor,
      ]),
    ),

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

    // Dropdown sources for `<sa-select [api]="…">`. Every admin lookup endpoint
    // returns `{ _id, label }` rows with the label already localized from
    // `x-lang`.
    provideCache(
      {
        api_urls: {
          'admin-roles': 'admin-roles/lookup',
          admins: 'admins/lookup',
          tenants: 'tenants/lookup',
          // The master catalogue's pickers. A lookup is capped at 50 rows
          // server-side and there are ~1,000 master parameters, so their
          // pickers search rather than scroll.
          // The analyses a designer previews its look over.
          'catalogue-tests': 'catalogue-templates/tests/lookup',
          'catalogue-parameters': 'catalogue-templates/parameters/lookup',
          'catalogue-profiles': 'catalogue-templates/profiles/lookup',
          // The letterhead a report design points at.
          'catalogue-letterheads': 'catalogue-templates/letterheads/lookup',
        },
      },
      ApiService,
    ),

    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
  ],
};
