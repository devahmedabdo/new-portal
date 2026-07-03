import { InjectionToken, Provider } from '@angular/core';

export interface IconConfig {
  path?: string;
  classes?: string;
  size?: number;
  width?: number;
  height?: number;
  reflect_in_rtl?: boolean;
}

export const ICON_CONFIG = new InjectionToken<IconConfig>('ICON_CONFIG');

export const ICON_DEFAULTS: IconConfig = {
  path: 'icons/icons.svg#',
  classes: '',
  size: 24,
  width: 24,
  height: 24,
  reflect_in_rtl: true,
};

/**
 * Helper to provide icon configuration when using the component as standalone.
 * Usage: add `...provideIcon({ path: '/assets/icons.svg#' })` to your app providers
 */
export function provideIcon(config: Partial<IconConfig> = {}): Provider[] {
  const merged: IconConfig = { ...ICON_DEFAULTS, ...config };
  return [{ provide: ICON_CONFIG, useValue: merged }];
}
