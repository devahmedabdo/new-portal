import {
  ApplicationConfig,
  computed,
  EnvironmentInjector,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter } from '@angular/router';
import { providePageHead, provideSaI18n } from '@space/ui';

import { routes } from './app.routes';
import { provideTransloco } from '@jsverse/transloco';
import { LangService, TranslocoHttpLoader } from '@space/core-translate';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { AuthService } from './core/auth/auth.service';
import { AccountsService } from './core/auth/accounts.service';
import { createSessionStorageAdapter } from './core/auth/session-storage.adapter';
import {
  PERMISSIONS_STORAGE_ADAPTER,
  PermissionsStore,
} from '@space/core-permissions';
import { EXPORT_BRANDING, ExportBranding } from '@space/core-export';
import { SystemInitService } from './core/system/system-init.service';
import { SocketService } from './core/realtime/socket.service';
import { authTokenInterceptor } from './core/http/auth-token.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';
import { errorInterceptor } from './core/http/error.interceptor';
import { buildVersionInterceptor } from './core/http/build-version.interceptor';
import { BuildVersionService } from './core/system/build-version.service';
import { cacheInvalidationInterceptor, provideCache } from '@space/core-http';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { ApiService } from './core/services/api.service';
import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';

export const appConfig: ApplicationConfig = {
  providers: [
    {
      // Printed/exported documents are branded with the lab from the session.
      provide: EXPORT_BRANDING,
      useFactory: (): ExportBranding => {
        const auth = inject(AuthService);
        const lang = inject(LangService);
        return {
          orgName: computed(() => {
            const tenant = auth.tenantInfo();
            return tenant ? tenant.name[lang.lang()] || tenant.name.en : '';
          }),
          logo: computed(() => auth.tenantInfo()?.logo ?? null),
        };
      },
    },
    provideBrowserGlobalErrorListeners(),
    provideAppInitializer(() => {
      const accounts = inject(AccountsService);
      const injector = inject(EnvironmentInjector);
      return accounts.init().then(() => {
        // Restores the stored session, then opens the realtime socket and
        // seeds the bell / critical-alert badges.
        void injector.get(AuthService);
        void injector.get(SocketService);
        injector.get(SystemInitService).load();
      });
    }),
    provideAppInitializer(() => inject(PermissionsStore).hydrateFromStorage()),
    // This page's version, to compare with the server's (an installed server only).
    provideAppInitializer(() => inject(BuildVersionService).load()),
    {
      provide: PERMISSIONS_STORAGE_ADAPTER,
      useFactory: () => createSessionStorageAdapter(),
    },
    provideHttpClient(
      withInterceptors([
        // Outermost first: a successful write drops the lookup entries it
        // could have staled, language is stamped on the way out, errors are
        // unwrapped on the way back, and the token interceptor sits innermost
        // so its refresh-and-retry sees the raw 401.
        cacheInvalidationInterceptor,
        langInterceptor,
        errorInterceptor,
        authTokenInterceptor,
        // Innermost: it reads the server's version off the raw answer, failures included.
        buildVersionInterceptor,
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
    provideRouter(routes),
    // Binds the shared breadcrumb/title to the head the active route declares,
    // so `<app-page-head>` can be rendered once by the layout.
    providePageHead(),
    // No argument: the shared components follow LangService (ar_EG / en_US).
    provideSaI18n(),
    provideSpaceBootstrap(),
    // Dropdown sources for `<sa-select [api]="…">` — every LIS lookup
    // endpoint returns `{ _id, label }` rows, already localized.
    provideCache(
      {
        api_urls: {
          patients: 'patients/lookup',
          // What a visit's doctor field suggests from.
          doctors: 'doctors/lookup',
          'test-categories': 'test-categories/lookup',
          // Only the ones that may BE a parent: a category already under another
          // cannot take a third level, and the server refuses it.
          'test-categories-top': 'test-categories/lookup?topLevel=true',
          'test-definitions': 'test-definitions/lookup',
          // The visit picker's whole catalogue (`PickerCatalogue`). Never fetched
          // through here — the picker reads it page by page itself — but
          // registered so that any write to `test-definitions/…` drops it.
          'test-picker': 'test-definitions',
          // The lab's own bundles — what the visit picker offers as chips.
          'test-groups': 'test-groups/lookup',
          'price-lists': 'price-lists/lookup',
          'report-templates': 'report-templates/lookup',
          'insurance-companies': 'insurance-companies/lookup',
          // Active categories only: what a new expense may be filed under.
          'expense-categories': 'expense-categories/lookup',
          // Live, ACTIVE suppliers only — what a new expense may name. An
          // expense already naming a retired one reads it from its own row.
          suppliers: 'suppliers/lookup',
          // ACTIVE tax codes only — what a test, a category or the lab default may name.
          'tax-codes': 'tax-codes/lookup',
          users: 'users/lookup',
          branches: 'branches/lookup',
          'reference-profiles': 'reference-profiles/lookup',
          // The reusable parameters an analysis picks its columns from.
          'lab-parameters': 'lab-parameters/lookup',
          // Analyser connection: the connector picker and the message log's analyser filter.
          'instrument-connectors': 'instrument-connectors/lookup',
          instruments: 'instruments/lookup',
          roles: 'roles/lookup',
        },
        // Importing the platform catalogue adds tests under another path.
        invalidated_by: { 'test-picker': ['catalogue/import'] },
      },
      ApiService,
    ),
    // The shared export toolbar talks to the app through this token rather
    // than importing ApiService from the lib.
    { provide: EXPORT_API_CLIENT, useExisting: ApiService },

    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },
  ],
};
