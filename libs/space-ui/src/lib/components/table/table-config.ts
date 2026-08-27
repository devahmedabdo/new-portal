import { InjectionToken, Provider } from '@angular/core'; 

export interface TableConfig {
  classes?: string;
  last_row_classes?: string;
  virtual_limit?: number;

}

export const TABEL_CONFIG = new InjectionToken<TableConfig>('TABEL_CONFIG');


export const TABEL_DEFAULTS: TableConfig = {
  classes: '',
  last_row_classes: '',
  virtual_limit: 25,


};

export function provideTable(config: Partial<TableConfig> = {}): Provider[] {
  const merged: TableConfig = { ...TABEL_DEFAULTS, ...config };
  return [{ provide: TABEL_CONFIG, useValue: merged }];
}
