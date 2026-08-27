import { InjectionToken, Provider } from '@angular/core';
import { TooltipPosition } from './interfaces/tooltip';
export interface TooltipConfig {
  position?: TooltipPosition;
  classes?: string;
}
export const TOOLTIP_CONFIG = new InjectionToken<TooltipConfig>('TOOLTIP_CONFIG');
export const TOOLTIP_DEFAULTS: TooltipConfig = {
  position: 'c',
  classes: 'cursor-help',
};
export function provideTooltip(config: Partial<TooltipConfig> = {}): Provider[] {
  const merged: TooltipConfig = { ...TOOLTIP_DEFAULTS, ...config };
  return [{ provide: TOOLTIP_CONFIG, useValue: merged }];
}
