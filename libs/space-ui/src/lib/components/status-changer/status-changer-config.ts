import { InjectionToken, Provider } from '@angular/core'; 
import { Color } from '../../interfaces/colors';

export interface Statuses {
  name: any
  id: number
  class: Color
}
export interface StatusChangerConfig {
  classes?: string;
  statuses? : Statuses[]
}

export const STATUS_CHANGER_CONFIG = new InjectionToken<StatusChangerConfig>('STATUS_CHANGER_CONFIG');

export const STATUS_CHANGER_DEFAULTS: StatusChangerConfig = {
 
};

export function provideStatusChanger(config: Partial<StatusChangerConfig> = {}): Provider[] {
  const merged: StatusChangerConfig = { ...STATUS_CHANGER_DEFAULTS, ...config };
  return [{ provide: STATUS_CHANGER_CONFIG, useValue: merged }];
}
