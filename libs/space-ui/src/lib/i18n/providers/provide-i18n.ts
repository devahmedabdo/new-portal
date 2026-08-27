import { Provider } from '@angular/core';
import { LangService } from '@space-core-translate';
import { SaLocale, SaLocaleMap } from '../interfaces/locale.interface';
import { ar_EG } from '../locales/ar_EG/index';
import { en_US } from '../locales/en_US/index';
import { SA_DATEPICKER_I18N } from '../tokens/datepicker';
import { SA_EDITOR_I18N } from '../tokens/editor';
import { SA_EMPTY_I18N } from '../tokens/empty';
import { SA_GENERAL_I18N } from '../tokens/general';
import { SA_LOCALE } from '../tokens/locale';
import { SA_MODAL_I18N } from '../tokens/modal';
import { SA_PAGINATION_I18N } from '../tokens/pagination';
import { SA_PERMISSION_I18N } from '../tokens/permissions';
import { SA_SELECT_I18N } from '../tokens/select';
import { SA_TAG_I18N } from '../tokens/tag';
import { SA_UPLOADER_I18N } from '../tokens/uploader';
import { SA_TIMEPICKER_I18N } from '../tokens/timepicker';
import { SA_TOAST_I18N } from '../tokens/toast';

/** What you get by calling `provideSaI18n()` with no argument. */
export const SA_LOCALES: SaLocaleMap = { ar: ar_EG, en: en_US };

const isLocale = (value: SaLocale | SaLocaleMap): value is SaLocale => 'dir' in value;

/**
 * Wires every shared component's strings to the app's active language.
 *
 *   provideSaI18n()                      // ar + en, follows LangService
 *   provideSaI18n({ ar: myAr, en: myEn}) // same, with your own copy
 *   provideSaI18n(ar_EG)                 // pin one language, ignore LangService
 *
 * Resolution happens once, on first injection. That is enough because
 * `LangService.set()` reloads the document — there is no in-place language
 * swap to react to.
 */
export function provideSaI18n(locales: SaLocale | SaLocaleMap = SA_LOCALES): Provider[] {
  const slice = <T>(pick: (locale: SaLocale) => T) => ({
    useFactory: (locale: SaLocale) => pick(locale),
    deps: [SA_LOCALE],
  });

  return [
    {
      provide: SA_LOCALE,
      useFactory: (lang: LangService): SaLocale =>
        isLocale(locales)
          ? locales
          : locales[lang.lang()] ?? locales.ar ?? locales.en ?? ar_EG,
      deps: [LangService],
    },
    { provide: SA_DATEPICKER_I18N, ...slice((l) => l.datepicker) },
    { provide: SA_SELECT_I18N, ...slice((l) => l.select) },
    { provide: SA_TIMEPICKER_I18N, ...slice((l) => l.timepicker) },
    { provide: SA_PAGINATION_I18N, ...slice((l) => l.pagination) },
    { provide: SA_TOAST_I18N, ...slice((l) => l.toast) },
    { provide: SA_EMPTY_I18N, ...slice((l) => l.empty) },
    { provide: SA_PERMISSION_I18N, ...slice((l) => l.permissions) },
    { provide: SA_GENERAL_I18N, ...slice((l) => l.general) },
    { provide: SA_TAG_I18N, ...slice((l) => l.tag) },
    { provide: SA_EDITOR_I18N, ...slice((l) => l.editor) },
    { provide: SA_UPLOADER_I18N, ...slice((l) => l.uploader) },
    { provide: SA_MODAL_I18N, ...slice((l) => l.modal) },
  ];
}
