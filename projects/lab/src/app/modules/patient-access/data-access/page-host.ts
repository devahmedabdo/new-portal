import { DOCUMENT } from '@angular/common';
import { InjectionToken, inject } from '@angular/core';

/**
 * The host this page was opened on — `almehwar.spacea.dev` for a laboratory's
 * patients on its own address. A token so a spec can be a laboratory's host
 * without moving the test runner's `location`.
 */
export const PAGE_HOST = new InjectionToken<string>('PAGE_HOST', {
  providedIn: 'root',
  factory: () => inject(DOCUMENT).location?.hostname ?? '',
});
