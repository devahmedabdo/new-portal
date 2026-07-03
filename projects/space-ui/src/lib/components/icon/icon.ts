import { Component, input, inject } from '@angular/core';
import { ICON_CONFIG, IconConfig } from './icon-config';

@Component({
  selector: 'sa-icon',
  standalone: true, 
  templateUrl: './icon.html',
  styleUrls: ['./icon.scss']
})
export class Icon {
  // inject config defaults and use them as the input default values
  private readonly _cfg = inject(ICON_CONFIG, { optional: true }) as IconConfig | undefined;
  path = input<string>(this._cfg?.path ?? 'icons/icons.svg#');
  classes = input<string>(this._cfg?.classes ?? '');
  icon = input.required<string>();
  size = input<number>(this._cfg?.size ?? 24);
  width = input<number>(this._cfg?.width ?? 24);
  height = input<number>(this._cfg?.height ?? 24);
  reflect_in_rtl = input<boolean>(this._cfg?.reflect_in_rtl ?? true);
}
