import { StorageService } from '@space-core-storage';
import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';

export type AppLang = 'ar' | 'en';

const STORAGE_KEY = 'space-lang';

/** Runtime language + document direction (Arabic-first, like the prototype). */
@Injectable({ providedIn: 'root' })
export class LangService {
  private readonly document = inject(DOCUMENT);
  private readonly transloco = inject(TranslocoService);
  storage = inject(StorageService);
  private readonly langState = signal<AppLang>('ar');

  readonly lang = this.langState.asReadonly();
  readonly dir = computed(() => {
    return {
      ar: 'rtl',
      en: 'ltr',
    }[this.lang()];
  });

  readonly isRtl = computed(() => {
    return this.dir() == 'rtl';
  });

  initialize(): void {
    this.langState.set(this.readStoredLang());
  }

  /** Single source of truth for reading direction (consumers never compare language codes). */
  readonly rtl = computed(() => this.langState() === 'ar');

  constructor() {
    effect(() => {
      const lang = this.langState();
      this.transloco.setActiveLang(lang);
      this.document.documentElement.lang = lang;
      console.log(lang);
      this.document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
      this.storage.set(STORAGE_KEY, lang);
    });
  }

  /**
   * Switching language does a full reload: server responses are localized
   * via Accept-Language, so already-loaded data would otherwise stay in the
   * previous language.
   */
  set(lang: AppLang): void {
    if (lang === this.langState()) return;
    this.storage.set(STORAGE_KEY, lang);
    this.document.defaultView?.location.reload();
  }

  toggle(): void {
    this.set(this.langState() === 'ar' ? 'en' : 'ar');
  }
  readStoredLang(): AppLang {
    return this.storage.get(STORAGE_KEY) === 'en' ? 'en' : 'ar';
  }
}
