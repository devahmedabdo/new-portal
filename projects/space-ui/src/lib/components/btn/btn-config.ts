import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';

export interface BtnConfig {
  classes?: string;
  color?: Color | '';
  role?: string;
  notify?: boolean;
  notify_class?: string;
  loading?: boolean;
  loading_circles?: boolean;
  icon_size?: number;
  icon_in_last_size?: number;
}

export const BTN_CONFIG = new InjectionToken<BtnConfig>('BTN_CONFIG');

export const BTN_DEFAULTS: BtnConfig = {
  classes: 'primary',
  color: 'success',
  role: 'button',
  notify:false,
  notify_class:'bg-error-500',
  loading:false,
  loading_circles:false,
  icon_size: 20,
  icon_in_last_size: 20,
};

export function provideBtn(config: Partial<BtnConfig> = {}): Provider[] {
  const merged: BtnConfig = { ...BTN_DEFAULTS, ...config };
  return [{ provide: BTN_CONFIG, useValue: merged }];
}
