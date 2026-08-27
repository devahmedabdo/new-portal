import { EnvironmentProviders, Provider, signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { CACHE_API_CLIENT, CACHE_CONFIG } from '@space-core-http';
import { LangService } from '@space-core-translate';
import { of } from 'rxjs';

import { SaLocale } from '../lib/i18n/interfaces/locale.interface';
import { ar_EG } from '../lib/i18n/locales/ar_EG/index';
import { SA_DATEPICKER_I18N } from '../lib/i18n/tokens/datepicker';
import { SA_EDITOR_I18N } from '../lib/i18n/tokens/editor';
import { SA_EMPTY_I18N } from '../lib/i18n/tokens/empty';
import { SA_GENERAL_I18N } from '../lib/i18n/tokens/general';
import { SA_LOCALE } from '../lib/i18n/tokens/locale';
import { SA_MODAL_I18N } from '../lib/i18n/tokens/modal';
import { SA_PAGINATION_I18N } from '../lib/i18n/tokens/pagination';
import { SA_PERMISSION_I18N } from '../lib/i18n/tokens/permissions';
import { SA_SELECT_I18N } from '../lib/i18n/tokens/select';
import { SA_TAG_I18N } from '../lib/i18n/tokens/tag';
import { SA_UPLOADER_I18N } from '../lib/i18n/tokens/uploader';
import { SA_TIMEPICKER_I18N } from '../lib/i18n/tokens/timepicker';
import { SA_TOAST_I18N } from '../lib/i18n/tokens/toast';

/**
 * Everything a space-ui component needs from its environment, stubbed.
 *
 *   TestBed.configureTestingModule({
 *     imports: [Select],
 *     providers: [provideSpaceUiTesting()],
 *   })
 *
 * Locale strings come straight from `ar_EG` rather than through
 * `provideSaI18n`, so specs do not have to stand up Transloco to render a
 * component that merely reads a placeholder.
 */
export function provideSpaceUiTesting(
  locale: SaLocale = ar_EG,
): (Provider | EnvironmentProviders)[] {
  return [
    provideRouter([]),

    { provide: SA_LOCALE, useValue: locale },
    { provide: SA_DATEPICKER_I18N, useValue: locale.datepicker },
    { provide: SA_SELECT_I18N, useValue: locale.select },
    { provide: SA_TIMEPICKER_I18N, useValue: locale.timepicker },
    { provide: SA_PAGINATION_I18N, useValue: locale.pagination },
    { provide: SA_TOAST_I18N, useValue: locale.toast },
    { provide: SA_EMPTY_I18N, useValue: locale.empty },
    { provide: SA_PERMISSION_I18N, useValue: locale.permissions },
    { provide: SA_GENERAL_I18N, useValue: locale.general },
    { provide: SA_TAG_I18N, useValue: locale.tag },
    { provide: SA_EDITOR_I18N, useValue: locale.editor },
    { provide: SA_UPLOADER_I18N, useValue: locale.uploader },
    { provide: SA_MODAL_I18N, useValue: locale.modal },

    // `LangPipe` only ever reads `lang()`; the real service would drag in
    // Transloco, storage and a document-level effect.
    {
      provide: LangService,
      useValue: { lang: signal(locale.dir === 'rtl' ? 'ar' : 'en') },
    },

    // Lookup cache with no endpoints registered — components that fetch on
    // init resolve to an empty list instead of throwing.
    { provide: CACHE_CONFIG, useValue: { api_urls: {} } },
    { provide: CACHE_API_CLIENT, useValue: { get: () => of([]) } },
  ];
}
