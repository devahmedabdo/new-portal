import { inject, provideEnvironmentInitializer } from '@angular/core';
import { LangService } from './lang.service';

export function provideLanguage() {
  return provideEnvironmentInitializer(() => {
    inject(LangService).initialize();
  });
}
