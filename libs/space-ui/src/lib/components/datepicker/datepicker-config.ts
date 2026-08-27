import { InjectionToken, Provider } from '@angular/core';
import { Range } from './interfaces/datepicker';

export interface DatepickerConfig {
  classes?: string
  range?: boolean
  show_time?: boolean
  icon?: string
  ranges?: Range[]
  start_date_key?: string
  end_date_key?: string
  format?: string
  days?: { [x: string]: string[] };
  months?: { [x: string]: string[] };
  back_btn_text?: {
    [x: string]: string
  };

}

export const DATEPICKER_CONFIG = new InjectionToken<DatepickerConfig>('DATEPICKER_CONFIG');

export const DATEPICKER_DEFAULTS: DatepickerConfig = {

};


export function provideDatepicker(config: Partial<DatepickerConfig> = {}): Provider[] {
  const merged: DatepickerConfig = { ...DATEPICKER_DEFAULTS, ...config };
  return [{ provide: DATEPICKER_CONFIG, useValue: merged }];
}
