import { InjectionToken, Provider } from '@angular/core';
import { ToastType } from '../toast/interfaces/toast';

export interface ToastConfig {
  classes?: string;
  duration?: number;
  type?: ToastType;
  icons: { [x in ToastType]: string };
  headers: { [x in ToastType]: { en: string, ar: string } | string };
}
export const TOAST_CONFIG = new InjectionToken<ToastConfig>('TOAST_CONFIG');
export const TOAST_DEFAULTS: ToastConfig = {
  classes: '',
  duration: 5000,
  type: 'success',
  icons: {
    success: 'circle-check',
    error: 'circle-error',
    warning: 'circle-warning',
    primary: 'circle-check',
    info: 'circle-info'
  },
  headers: {
    success: { en: 'Action Completed', ar: 'تمت العملية' },
    error: { en: 'An Error Occurred', ar: 'حدث خطأ' },
    warning: { en: 'Please Be Careful', ar: 'يرجى الانتباه' },
    primary: { en: 'Important Notice', ar: 'إشعار هام' },
    info: { en: 'For Your Information', ar: 'للعلم' }
  }
};
export function provideToast(config: Partial<ToastConfig> = {}): Provider[] {
  const merged: ToastConfig = { ...TOAST_DEFAULTS, ...config };
  return [{ provide: TOAST_CONFIG, useValue: merged }];
}
