import { Pipe, PipeTransform, inject } from '@angular/core';
import { LangService } from '@space/core-translate';

/**
 * Money, formatted for the active language: `{{ totals.net | money }}`.
 *
 * Prices in a convoy are whole pounds far more often than not, so the default
 * drops a trailing `.00` and only shows decimals when there are any — a column
 * of `150` reads faster than a column of `150.00`, and the two-decimal form is
 * still available by passing the digits explicitly (the receipt uses it).
 *
 * Purely presentational: the arithmetic is `core/data/money.ts`, and nothing
 * here rounds a value that gets stored.
 */
@Pipe({ name: 'money', pure: true })
export class MoneyPipe implements PipeTransform {
  private readonly lang = inject(LangService);

  transform(value: number | null | undefined, fractionDigits?: number): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';

    const digits = fractionDigits ?? (Number.isInteger(value) ? 0 : 2);
    return new Intl.NumberFormat(this.lang.lang() === 'ar' ? 'ar-EG' : 'en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: Math.max(digits, 2),
      // Western digits in both languages: the lab's paperwork, its price list
      // and its calculator all use them, and Arabic-Indic numerals here would
      // be the only place they appear.
      numberingSystem: 'latn',
    }).format(value);
  }
}
