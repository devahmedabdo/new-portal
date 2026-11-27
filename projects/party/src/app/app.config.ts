import { OVERLAY_DEFAULT_CONFIG } from '@angular/cdk/overlay';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { ApplicationConfig, isDevMode, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideRouter, withInMemoryScrolling } from '@angular/router';
import { provideTransloco } from '@jsverse/transloco';
import { provideSpaceBootstrap } from '@space/core-bootstrap';
import { TranslocoHttpLoader } from '@space/core-translate';
import { provideSaI18n, provideChunkErrorRecovery } from '@space/ui';

import { routes } from './app.routes';
import { errorInterceptor } from './core/http/error.interceptor';
import { langInterceptor } from './core/http/lang.interceptor';

/**
 * The watch-party app. No sign-in: a person is a display name kept on their
 * own device (`core/identity.ts`), a room is reached by its code, and
 * everything live goes over one socket (`party/party-socket.ts`). Hence no
 * auth, no permissions and no `provideCache`.
 */
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideHttpClient(withInterceptors([langInterceptor, errorInterceptor])),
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
  ],
};
