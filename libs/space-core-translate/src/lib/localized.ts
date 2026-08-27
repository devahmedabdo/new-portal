import { Pipe, PipeTransform, inject } from '@angular/core';

import { LangService } from './lang.service';

/** Spatie translatable payload: `{ ar: '...', en: '...' }`. */
export interface LocalizedText {
  ar: string;
  en: string;
}

export type Localized =   LocalizedText;
export type AcceptableValue =   Localized | null | undefined| string;

/** Resolve a possibly-localized value for the active language. */
export function localize(value: AcceptableValue, lang: 'ar' | 'en'): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  return value[lang] || value.ar || value.en || '';
}

/** `{{ row.name | localized }}` — resolves {ar,en} payloads (or strings). */
@Pipe({ name: 'localized', pure: true })
export class LocalizedPipe implements PipeTransform {
  private readonly lang = inject(LangService);

  transform(value: AcceptableValue,otherLang?:string): string {
    if(otherLang) return this.lang.lang() == 'ar' ? otherLang : (value as string)
    return localize(value, this.lang.lang());
  }
}
