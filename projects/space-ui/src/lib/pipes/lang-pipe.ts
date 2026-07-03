import { inject, Pipe, PipeTransform } from '@angular/core';
import { AppTranslateService } from '../services/translate.service';
import { Lang } from '../interfaces/lang';

@Pipe({
  name: 'lang',
})
export class LangPipe implements PipeTransform {
  private app_translate_s = inject(AppTranslateService)
  transform(value: Lang | string |Lang, fallback?: string): string {
    const lang = this.app_translate_s.lang();
    if (typeof value !== 'object') {
      if (fallback == undefined) fallback = value
      return lang == "en" ? value : fallback;
    }
    return (value as any)?.[lang] || value?.en || value?.ar;
  }
}