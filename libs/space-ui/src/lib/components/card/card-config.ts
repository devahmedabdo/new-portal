import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';
export interface CardConfig {
  classes?: string;
  /** Default tone behind the header icon. */
  color?: Color;
}
export const CARD_CONFIG = new InjectionToken<CardConfig>('CARD_CONFIG');
export const CARD_DEFAULTS: CardConfig = {
  classes: '',
  color: 'primary',
};
export function provideCard(config: Partial<CardConfig> = {}): Provider[] {
  const merged: CardConfig = { ...CARD_DEFAULTS, ...config };
  return [{ provide: CARD_CONFIG, useValue: merged }];
}
