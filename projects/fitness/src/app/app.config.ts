import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideHttpClient } from '@angular/common/http';
import { ApplicationConfig, inject, isDevMode, provideAppInitializer, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTransloco } from '@jsverse/transloco';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { TranslocoHttpLoader } from '@space/core-translate';
import { provideSaI18n, provideChunkErrorRecovery } from '@space/ui';

import { routes } from './app.routes';
import { provideInlineIconSprite } from './core/icons/inline-sprite';
import { IndexedDbRows, requestPersistentStorage } from './core/indexed-db';
import { localStorageRows, ROW_STORE } from './core/local-db';
import './core/locale';

/**
 * The fitness app has no backend. Meals, logs and the plan live in IndexedDB,
 * the profile and the AI key in `localStorage` (`core/local-db.ts`,
 * `core/indexed-db.ts`); the only HTTP it does is fetching its
 * own files — translations and the exercise library — which the service
 * worker serves from its cache once installed. Hence no interceptors, no auth
 * and no `provideCache`.
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    // The data: IndexedDB, opened, migrated from localStorage and loaded
    // BEFORE the first screen renders — so every store reads synchronously,
    // and none is created against the wrong store. See `core/indexed-db.ts`.
    provideAppInitializer(() => {
      requestPersistentStorage();
      return inject(IndexedDbRows).open();
    }),
    {
      provide: ROW_STORE,
      useFactory: () => {
        const idb = inject(IndexedDbRows);
        return idb.ready ? idb : localStorageRows;
      },
    },

    // Icons are inlined into the document rather than referenced as an
    // external file — see `inline-sprite.ts`. That is what makes them survive
    // being offline.
    provideInlineIconSprite(),

    provideHttpClient(),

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
    provideRouter(routes, withInMemoryScrolling({ scrollPositionRestoration: 'top' })),

    // No argument: the shared components follow LangService (ar_EG / en_US).
    provideSaI18n(),
    provideSpaceBootstrap(),

    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },

    /*
     * The service worker is what makes this installable and offline — the app
     * shell AND the whole exercise library (≈150 MB of images and GIFs), which
     * it downloads in the background after the first visit.
     *
     * It only exists in a production build: `ng serve` emits no worker, and a
     * worker in front of a dev server serves yesterday's bundle back at you.
     * To try it: `npm run preview:fitness`.
     *
     * Registration waits five seconds at most for the app to settle, so the
     * first visit starts the offline download as early as it can.
     */
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
