import { InjectionToken, Provider } from '@angular/core';
import { TooltipPosition } from '../tooltip/interfaces/tooltip';

export interface SelectConfig { 
  dropmenu_classes?: TooltipPosition;
  hug_height?: boolean;
  classes?: string;
  server_search_key?: string;
}

export const SELECT_CONFIG = new InjectionToken<SelectConfig>('SELECT_CONFIG');


export const SELECT_DEFAULTS: SelectConfig = {


};

export function provideSelect(config: Partial<SelectConfig> = {}): Provider[] {
  const merged: SelectConfig = { ...SELECT_DEFAULTS, ...config };
  return [{ provide: SELECT_CONFIG, useValue: merged }];
}
