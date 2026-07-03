import { SaDatepickerI18n } from './datepicker';
import { SaEmptyI18n } from './empty';
import { SaGeneralI18n } from './general';
import { SaPaginationI18n } from './pagination';
import { SaPermissionI18n } from './permissions';
import { SaSelectI18n } from './select';
import { SaTagI18n } from './tag';
import { SaTimepickerI18n } from './timepicker';
import { SaToastI18n } from './toast';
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
  dir: 'rtl' | 'ltr';
}
