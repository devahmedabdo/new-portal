import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideHttpClient } from '@angular/common/http';
import {
  ApplicationConfig,
  inject,
  isDevMode,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
} from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideServiceWorker } from '@angular/service-worker';
import { provideTransloco } from '@jsverse/transloco';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { TranslocoHttpLoader } from '@space/core-translate';
import { providePageHead, provideSaI18n, provideChunkErrorRecovery } from '@space/ui';

import { routes } from './app.routes';
import { BootstrapService } from './core/data/bootstrap.service';
import { provideInlineIconSprite } from './core/icons/inline-sprite';

/**
 * Convoys runs with no backend at all: the only HTTP the app does is fetching
 * its own translation bundles, which is why there is no interceptor chain, no
 * auth and no `provideCache` here. Everything else — the patient list, the
 * price list, the books — is served out of `localStorage` by the stores in
 * `core/data`, so it keeps working in a tent with no signal.
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),

    // Seeds the catalogue and opens a convoy before the first screen paints.
    provideAppInitializer(() => inject(BootstrapService).init()),

    // Icons are inlined into the document rather than referenced as an
    // external file — see the note in `inline-sprite.ts`. This is what makes
    // them survive being offline.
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
    provideRouter(
      routes,
      // Registration is a long form; coming back from the patient list should
      // start at the top of it rather than halfway down the catalogue.
      withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' }),
    ),

    // No argument: the shared components follow LangService (ar_EG / en_US).
    provideSaI18n(),
    provideSpaceBootstrap(),
    providePageHead(),

    { provide: OVERLAY_DEFAULT_CONFIG, useValue: { usePopover: false } },

    /*
     * The service worker is what makes this installable and genuinely offline.
     *
     * It only exists in a production build. `ng serve` neither emits
     * `ngsw-worker.js` (the `serviceWorker` option is on the production
     * configuration) nor registers one (`isDevMode()`), because a worker in
     * front of a dev server serves yesterday's bundle back at you. To exercise
     * it: `npm run preview:convoys`.
     *
     * Registration waits for the app to go stable so it never competes with
     * the first paint — but only for five seconds. The whole point of this app
     * is working with no signal, and a first visit that ends before the shell
     * has been cached leaves the user with nothing.
     */
    provideServiceWorker('ngsw-worker.js', {
      enabled: !isDevMode(),
      registrationStrategy: 'registerWhenStable:5000',
    }),
  ],
};
