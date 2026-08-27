import { InjectionToken, Provider } from '@angular/core';

export interface MenuItemConfig {
  classes?: string;
  icon_size: number;
}

export const MENU_ITEM_CONFIG = new InjectionToken<MenuItemConfig>('MENU_ITEM_CONFIG');


export const MENU_ITEM_DEFAULTS: MenuItemConfig = {

  classes: '',
  icon_size: 20,
};

export interface PopupConfig {
  classes?: string;
  auto_close: boolean;
  outside_click: boolean;
  backdrop_class: string;
  header_class: string;
  max_height: number | undefined;
  width: number;
  has_backdrop: boolean;
}

export const POPUP_CONFIG = new InjectionToken<PopupConfig>('POPUP_CONFIG');


export const POPUP_DEFAULTS: PopupConfig = {
  classes: '',
  auto_close: true,
  outside_click: true,
  backdrop_class: 'popup-backdrop-class',
  header_class: 'w-fit',
  max_height: undefined,
  width: 250,
  has_backdrop: true,
};

export function provideMenuItem(config: Partial<MenuItemConfig> = {}): Provider[] {
  const merged: MenuItemConfig = { ...MENU_ITEM_DEFAULTS, ...config };
  return [{ provide: MENU_ITEM_CONFIG, useValue: merged }];
}
export function providePopup(config: Partial<PopupConfig> = {}): Provider[] {
  const merged: PopupConfig = { ...POPUP_DEFAULTS, ...config };
  return [{ provide: POPUP_CONFIG, useValue: merged }];
}
