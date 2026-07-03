import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';
import { SelectionType, Size } from './selection.interface';

export interface SelectionConfig {
  type?: SelectionType;
  color?: Color | '';
  color_of?: Color | '';
  classes?: string; 
  size?: Size; 
  circle?: boolean; 
  disabled_on_loading?: boolean;
}

export const SELECTION_CONFIG = new InjectionToken<SelectionConfig>('SELECTION_CONFIG');

export const SELECTION_DEFAULTS: SelectionConfig = {
  type: 'switch',
  color: 'success',
  color_of: '',
  size: 'l',
  disabled_on_loading: true,
  circle:false,

};

export function provideSelection(config: Partial<SelectionConfig> = {}): Provider[] {
  const merged: SelectionConfig = { ...SELECTION_DEFAULTS, ...config };
  return [{ provide: SELECTION_CONFIG, useValue: merged }];
}
