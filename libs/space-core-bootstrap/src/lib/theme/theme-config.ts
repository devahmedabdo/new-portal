export type ThemeMode = 'light' | 'dark' | 'system';

export interface ThemeSettings {
  mode: ThemeMode;
}

export const DEFAULT_THEME_SETTINGS: ThemeSettings = {
  mode: 'system',
};

export const THEME_STORAGE_KEY = 'space.theme';