import { InjectionToken, Provider } from '@angular/core'; 

export interface TabelConfig {
  classes?: string;
  last_row_classes?: string;
  virtual_limit?: number;

}

export const TABEL_CONFIG = new InjectionToken<TabelConfig>('TABEL_CONFIG');


export const TABEL_DEFAULTS: TabelConfig = {
  classes: '',
  last_row_classes: '',
  virtual_limit: 25,


};

export function provideTabel(config: Partial<TabelConfig> = {}): Provider[] {
  const merged: TabelConfig = { ...TABEL_DEFAULTS, ...config };
  return [{ provide: TABEL_CONFIG, useValue: merged }];
}
