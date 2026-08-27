import { computed, Injectable, signal } from '@angular/core';

import { StorageService } from '@space-core-storage';

import {
  DEFAULT_THEME_SETTINGS,
  THEME_STORAGE_KEY,
  ThemeSettings,
} from './theme-config';

import { applyTheme } from './theme.state';

@Injectable({
  providedIn: 'root',
})
export class ThemeService {
  private readonly settings = signal(DEFAULT_THEME_SETTINGS);

  readonly mode = computed(() => this.settings().mode);
  constructor(private readonly storage: StorageService) {}

  initialize(settings: ThemeSettings): void {
    this.settings.set(settings);
    applyTheme(settings);
  }

  set(mode: ThemeSettings['mode']): void {
    this.settings.update((v) => {
      return { ...v, mode };
    });
    this.storage.set(THEME_STORAGE_KEY, this.settings());
    applyTheme(this.settings());
  }
}
