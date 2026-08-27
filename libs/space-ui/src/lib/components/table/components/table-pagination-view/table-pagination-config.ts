import { InjectionToken, Provider } from '@angular/core';
export interface TablePaginationConfig {
  page_key?: string;
  limit_key?: string;
  total_key?: string; 
}
export const TABEL_PAGINATION_CONFIG = new InjectionToken<TablePaginationConfig>('TABEL_PAGINATION_CONFIG');
export const TABEL_PAGINATION_DEFAULTS: TablePaginationConfig = {
  page_key: 'page',
  limit_key: 'limit',
  total_key: 'total',  
};
export function provideTablePagination(config: Partial<TablePaginationConfig> = {}): Provider[] {
  const merged: TablePaginationConfig = { ...TABEL_PAGINATION_DEFAULTS, ...config };
  return [{ provide: TABEL_PAGINATION_CONFIG, useValue: merged }];
}
