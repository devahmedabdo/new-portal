import { InjectionToken } from '@angular/core';
import { SaLocale } from '../interfaces/locale.interface';

/** The whole resolved locale. Individual `SA_*_I18N` tokens are slices of it. */
export const SA_LOCALE = new InjectionToken<SaLocale>('SA_LOCALE');
