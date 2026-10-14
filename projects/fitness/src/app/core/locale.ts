/**
 * Arabic month and weekday names for the date pipe ("الأحد 27 سبتمبر"); its
 * digits stay Latin, like every other number in the app.
 *
 * Imported for its side effect by `app.config.ts` AND by every page that
 * formats a date, so a page rendered on its own — a spec — has the locale
 * too. Without it the date pipe throws "Missing locale data for 'ar'" while
 * rendering, and takes the whole page with it.
 */
import { registerLocaleData } from '@angular/common';
import localeAr from '@angular/common/locales/ar';

registerLocaleData(localeAr);
