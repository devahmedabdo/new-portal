import { inject } from '@angular/core';

import { StorageService } from '@space-core-storage';

import { ThemeService } from './theme.service';

import {
  DEFAULT_THEME_SETTINGS,
  THEME_STORAGE_KEY,
  ThemeSettings,
} from './theme-config';

export function initializeTheme(): void {
  const storage = inject(StorageService);

  const theme = inject(ThemeService);

  const settings = storage.get<ThemeSettings>(
    THEME_STORAGE_KEY,
    DEFAULT_THEME_SETTINGS,
  )!;

  theme.initialize(settings);
}

export function applyTheme(settings: ThemeSettings): void {
  console.log({settings})
  const root = document.documentElement;
  const isDark =
    settings.mode === 'dark' ||
    (settings.mode === 'system' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);

  root.classList.toggle('dark', isDark);
}
