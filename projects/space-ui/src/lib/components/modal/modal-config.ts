import { InjectionToken, Provider } from '@angular/core';
export interface ModalConfig {
  header?:boolean;
  footer_class?: string;
  classes?: string;
  center?:boolean;
  sa_width?:number;
  has_backdrop?:boolean;
  static_backdrop?:boolean;
  close_with_esc?:boolean;
    
}
export const MODAL_CONFIG = new InjectionToken<ModalConfig>('MODAL_CONFIG');
export const MODAL_DEFAULTS: ModalConfig = {
  header: true,
  footer_class: '',
  classes: '',
  center: false,
  sa_width: 600,
  has_backdrop: true,
  static_backdrop: false,
  close_with_esc: true,
};
export function provideModal(config: Partial<ModalConfig> = {}): Provider[] {
  const merged: ModalConfig = { ...MODAL_DEFAULTS, ...config };
  return [{ provide: MODAL_CONFIG, useValue: merged }];
}
