import { InjectionToken, Provider } from '@angular/core';

export interface TimePickerConfig {
  classes?: string
  format?: string
  show_secondes?: boolean
  show_now?: boolean
  icon?: string
}

export const TIMEPICKER_CONFIG = new InjectionToken<TimePickerConfig>('TIMEPICKER_CONFIG');

export const TIMEPICKER_DEFAULTS: TimePickerConfig = {};


export function provideTimePicker(config: Partial<TimePickerConfig> = {}): Provider[] {
  const merged: TimePickerConfig = { ...TIMEPICKER_DEFAULTS, ...config };
  return [{ provide: TIMEPICKER_CONFIG, useValue: merged }];
}
