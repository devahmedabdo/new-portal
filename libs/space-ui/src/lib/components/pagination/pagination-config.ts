import { InjectionToken, Provider } from '@angular/core';
export interface PaginationConfig {
  page_key?: string;
  limit_key?: string;
  total_key?: string;
  limits?: number[];
  side_line?: boolean;
}
export const PAGINATION_CONFIG = new InjectionToken<PaginationConfig>('PAGINATION_CONFIG');
export const PAGINATION_DEFAULTS: PaginationConfig = {
  page_key: 'page',
  limit_key: 'limit',
  total_key: 'total',
  limits: [10, 25, 50, 75, 100],
  side_line: true,
};
export function providePagination(config: Partial<PaginationConfig> = {}): Provider[] {
  const merged: PaginationConfig = { ...PAGINATION_DEFAULTS, ...config };
  return [{ provide: PAGINATION_CONFIG, useValue: merged }];
}
