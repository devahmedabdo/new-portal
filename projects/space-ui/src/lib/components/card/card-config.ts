import { InjectionToken, Provider } from '@angular/core';
export interface CardConfig {
  classes?: string;
}
export const CARD_CONFIG = new InjectionToken<CardConfig>('CARD_CONFIG');
export const CARD_DEFAULTS: CardConfig = {
  classes: '',
};
export function provideCard(config: Partial<CardConfig> = {}): Provider[] {
  const merged: CardConfig = { ...CARD_DEFAULTS, ...config };
  return [{ provide: CARD_CONFIG, useValue: merged }];
}
