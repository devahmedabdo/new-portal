import { Pipe, PipeTransform, inject } from '@angular/core';
import { LangService } from '@space-core-translate';

/**
 * Money, formatted for the active language: `{{ invoice.total | money }}`.
 *
 * Invoice arithmetic happens server-side, so this is purely presentational —
 * it never rounds a value before it is sent back.
 */
@Pipe({ name: 'money', pure: true })
export class MoneyPipe implements PipeTransform {
  private readonly lang = inject(LangService);

  transform(value: number | null | undefined, fractionDigits = 2): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';
    return new Intl.NumberFormat(this.lang.lang() === 'ar' ? 'ar-EG' : 'en-US', {
      minimumFractionDigits: fractionDigits,
      maximumFractionDigits: fractionDigits,
    }).format(value);
  }
}
