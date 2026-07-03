import { InjectionToken, Provider } from '@angular/core';
import { TooltipPostion } from '../tooltip/interfaces/tooltip';
import { Color } from '../../interfaces/colors'; 

export interface TagConfig {
  tooltip_postion?: TooltipPostion;
  classes?: string;
  input_classes?: string;
  show_pass_icon?: string;
  hide_pass_icon?: string;
  reflect_icon?: boolean;
  currency?: boolean;
  placeholder?: string;
  type?: string;
  color?: string | Color;
  required?: boolean;
  readonly?: boolean;
  autocomplete?: string;
  rows?: number;
  btn_icon?: string;
  btn_color?: string | Color; 
}

export const TAG_CONFIG = new InjectionToken<TagConfig>('TAG_CONFIG');


export const TAG_DEFAULTS:  TagConfig = {
  tooltip_postion: 'c', 
  classes: 'cursor-help',
  input_classes: '',
  placeholder: '',
  type: 'text',
  color: 'success',
  rows: 4,
  btn_icon: '',
  btn_color: ''
};

export function provideTag(config: Partial<TagConfig> = {}): Provider[] {
  const merged: TagConfig = { ...TAG_DEFAULTS, ...config };
  return [{ provide: TAG_CONFIG, useValue: merged }];
}
