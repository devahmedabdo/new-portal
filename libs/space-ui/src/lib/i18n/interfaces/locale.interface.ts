import { SaDatepickerI18n } from './datepicker';
import { SaEditorI18n } from './editor';
import { SaEmptyI18n } from './empty';
import { SaGeneralI18n } from './general';
import { SaModalI18n } from './modal';
import { SaPaginationI18n } from './pagination';
import { SaPermissionI18n } from './permissions';
import { SaSelectI18n } from './select';
import { SaTagI18n } from './tag';
import { SaUploaderI18n } from './uploader';
import { SaTimepickerI18n } from './timepicker';
import { SaToastI18n } from './toast';

/** Every string the shared components render, for one language. */
export interface SaLocale {
  datepicker: SaDatepickerI18n;
  pagination: SaPaginationI18n;
  toast: SaToastI18n;
  select: SaSelectI18n;
  empty: SaEmptyI18n;
  general: SaGeneralI18n;
  permissions: SaPermissionI18n;
  timepicker: SaTimepickerI18n;
  tag: SaTagI18n;
  editor: SaEditorI18n;
  uploader: SaUploaderI18n;
  modal: SaModalI18n;
  dir: 'rtl' | 'ltr';
}

/**
 * One `SaLocale` per app language. `provideSaI18n` picks the entry matching
 * whatever `LangService` resolved at bootstrap.
 */
export type SaLocaleMap = Partial<Record<AppLang, SaLocale>>;

/** Kept local to avoid a value import from the translate lib in a type file. */
type AppLang = 'ar' | 'en';
