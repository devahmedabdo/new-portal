import { MENU_ITEM_CONFIG, MenuItemConfig } from './../../popup-config';
import { Component, inject, input, output, TemplateRef, viewChild } from '@angular/core';
import { Popup } from '../../popup';
import { Icon } from '../../../icon/icon';
import { NgClass, NgTemplateOutlet } from '@angular/common'; 
import { Loading } from "../../../loading/loading";

@Component({
  selector: 'menu-item',
  imports: [Popup, Icon, NgClass, NgTemplateOutlet, Loading],
  templateUrl: './menu-item.html',
  styleUrl: './menu-item.scss'
})
export class MenuItem {
  private readonly _config = inject(MENU_ITEM_CONFIG, { optional: true }) as MenuItemConfig | undefined;

  submenu_popup = viewChild<Popup>('submenu_popup')
  loading = input<boolean>();
  select = input<boolean>();
  selected = input();
  icon = input<string>();
  icon_size = input<number>(this._config?.icon_size || 20);
  submenu = input<TemplateRef<MenuItem>>();
  devider = input<boolean>(false)
  classes = input<string>(this._config?.classes || '');
  random = input<number>(Math.random());
  clicked = output<Event>()

  hover_timeout: any = null;
  onMouseEnter() {
    clearTimeout(this.hover_timeout);
    this.submenu_popup()?.open();
  }
  onMouseLeave() {
    this.hover_timeout = setTimeout(() => {
      this.submenu_popup()?.close();
    }, 150); // 150ms delay gives time to reach submenu
  }
}
