import { Provider } from '@angular/core';
import { SaLocale } from '../interfaces/locale.interface';
import { SA_DATEPICKER_I18N } from '../tokens/datepicker';
import { SA_SELECT_I18N } from '../tokens/select';
import { SA_TIMEPICKER_I18N } from '../tokens/timepicker';
import { SA_PAGINATION_I18N } from '../tokens/pagination';
import { SA_TOAST_I18N } from '../tokens/toast';
import { SA_EMPTY_I18N } from '../tokens/empty';
import { SA_PERMISSION_I18N } from '../tokens/permissions';
import { SA_GENERAL_I18N } from '../tokens/general';
import { SA_TAG_I18N } from '../tokens/tag';

export function provideSaI18n(locale: SaLocale): Provider[] {
  return [
    { provide: SA_DATEPICKER_I18N, useValue: locale.datepicker },
    { provide: SA_SELECT_I18N, useValue: locale.select },
    { provide: SA_TIMEPICKER_I18N, useValue: locale.timepicker },
    { provide: SA_PAGINATION_I18N, useValue: locale.pagination },
    { provide: SA_TOAST_I18N, useValue: locale.toast },
    { provide: SA_EMPTY_I18N, useValue: locale.empty },
    { provide: SA_PERMISSION_I18N, useValue: locale.permissions },
    { provide: SA_GENERAL_I18N, useValue: locale.general },
    { provide: SA_TAG_I18N, useValue: locale.tag },
  ];
}
