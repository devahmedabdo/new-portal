

import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';
import { ControlErrors } from './interfaces/control';

export interface ControlConfig {
  classes?: string;
  input_classes?: string;
  show_pass_icon?: string;
  hide_pass_icon?: string;
  reflect_icon?: boolean;
  currency?: boolean;
  color?: string | Color;

  control_errors?: ControlErrors
}

export const CONTROL_CONFIG = new InjectionToken<ControlConfig>('CONTROL_CONFIG');

export const CONTROL_DEFAULTS: ControlConfig = {
  show_pass_icon: 'eye',
  hide_pass_icon: 'eye-slash',
  classes: 'cursor-help',
  input_classes: '',
  color: 'success',
};

export function provideControl(config: Partial<ControlConfig> = {}): Provider[] {
  const merged: ControlConfig = { ...CONTROL_DEFAULTS, ...config };
  return [{ provide: CONTROL_CONFIG, useValue: merged }];
}
