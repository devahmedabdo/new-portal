import { InjectionToken, Provider } from '@angular/core';
export interface TabelPaginationConfig {
  page_key?: string;
  limit_key?: string;
  total_key?: string; 
}
export const TABEL_PAGINATION_CONFIG = new InjectionToken<TabelPaginationConfig>('TABEL_PAGINATION_CONFIG');
export const TABEL_PAGINATION_DEFAULTS: TabelPaginationConfig = {
  page_key: 'page',
  limit_key: 'limit',
  total_key: 'total',  
};
export function provideTabelPagination(config: Partial<TabelPaginationConfig> = {}): Provider[] {
  const merged: TabelPaginationConfig = { ...TABEL_PAGINATION_DEFAULTS, ...config };
  return [{ provide: TABEL_PAGINATION_CONFIG, useValue: merged }];
}
