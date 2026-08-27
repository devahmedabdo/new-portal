import { inject, Pipe, PipeTransform } from '@angular/core';
import { Lang } from '../interfaces/lang';
import { LangService } from '@space-core-translate';

@Pipe({
  name: 'lang',
})
export class LangPipe implements PipeTransform {
  private app_translate_s = inject(LangService);
  transform(value: any, fallback?: string): any {
    const lang = this.app_translate_s.lang();
    if (typeof value !== 'object') {
      if (fallback == undefined) fallback = value;
      return lang == 'en' ? value : fallback;
    }
    return (value as any)?.[lang] || value?.en || value?.ar;
  }
}
