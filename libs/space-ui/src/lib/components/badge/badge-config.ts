import { InjectionToken, Provider } from '@angular/core';
import { Color } from '../../interfaces/colors';
import { ToneVariant } from '../tone/tone-config';

export interface BadgeConfig {
  classes?: string;
  color?: Color | '';
  variant?: ToneVariant;
  bordered?: boolean;
  full_rounded?: boolean;
  icon?: string;
}

export const BADGE_CONFIG = new InjectionToken<BadgeConfig>('BADGE_CONFIG');

export const BADGE_DEFAULTS: BadgeConfig = {
  classes: '',
  color: 'success',
  variant: 'soft',
  bordered: false,
  full_rounded: false,
  icon: '',
};

export function provideBadge(config: Partial<BadgeConfig> = {}): Provider[] {
  const merged: BadgeConfig = { ...BADGE_DEFAULTS, ...config };
  return [{ provide: BADGE_CONFIG, useValue: merged }];
}
