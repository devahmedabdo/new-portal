import { InjectionToken, Provider } from '@angular/core';
export interface TagConfig {
  classes?: string;
  input_classes?: string;
}

export const TAG_CONFIG = new InjectionToken<TagConfig>('TAG_CONFIG');
export const TAG_DEFAULTS: TagConfig = {
  classes: 'cursor-help',
  input_classes: '',
};

export function provideTag(config: Partial<TagConfig> = {}): Provider[] {
  const merged: TagConfig = { ...TAG_DEFAULTS, ...config };
  return [{ provide: TAG_CONFIG, useValue: merged }];
}
