import { Injectable, signal } from '@angular/core';
import { DEFAULT_LOCALE } from '../defaults/defaults';
import { SaLocale } from '../interfaces/locale.interface';
@Injectable({ providedIn: 'root' })
export class SaI18nService {
  private localeSignal = signal<SaLocale>(DEFAULT_LOCALE);
  locale = this.localeSignal.asReadonly();
  setLocale(locale: SaLocale) {
    this.localeSignal.set(locale);
  }
}
