import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';

export interface LoadingConfig {
  classes?: string
  color?:Color
  size?: string
  text?: string
  small?: boolean
  circles?: boolean
}

export const LOADING_CONFIG = new InjectionToken<LoadingConfig>('LOADING_CONFIG');

export const LOADING_DEFAULTS: LoadingConfig = {
  classes: 'h-60',
  size: 'size-5',
  color: 'success',
  text: '',
  small: false,
  circles: true,
};


export function provideLoading(config: Partial<LoadingConfig> = {}): Provider[] {
  const merged: LoadingConfig = { ...LOADING_DEFAULTS, ...config };
  return [{ provide: LOADING_CONFIG, useValue: merged }];
}
