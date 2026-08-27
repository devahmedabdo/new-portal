import { InjectionToken, Provider, Type } from '@angular/core';

/** One control contributed to the page's Toolbar by a capability provider. */
export interface ToolbarItem {
  /** Rendered via NgComponentOutlet — the component self-serves from DI. */
  component: Type<unknown>;
  /** Sort hint — lower renders first (default 0). */
  order?: number;
  /** 'start' renders before the projected content, 'end' after (default 'start'). */
  slot?: 'start' | 'end';
}

/**
 * Multi token: any capability provider (list store, bulk actions, header
 * keys, a future form, …) attaches its toolbar controls here. The Toolbar
 * renders whatever arrived, in `order`, knowing none of the contributors —
 * adding a capability never touches the Toolbar.
 */
export const ToolbarItemsProvider = new InjectionToken<readonly ToolbarItem[]>(
  'ToolbarItemsProvider',
);

/** Contribute one control to the page's Toolbar. */
export function provideToolbarItem(
  component: Type<unknown>,
  order = 0,
  slot: 'start' | 'end' = 'start',
): Provider {
  return { provide: ToolbarItemsProvider, useValue: { component, order, slot }, multi: true };
}
