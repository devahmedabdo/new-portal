import { Component, input, inject, computed, effect } from '@angular/core';
import { ICON_CONFIG, IconConfig } from './icon-config';
import { IconSpriteService } from './icon-sprite.service';

@Component({
  selector: 'sa-icon',
  standalone: true,
  templateUrl: './icon.html',
  styleUrls: ['./icon.scss'],
})
export class Icon {
  private readonly _cfg = inject(ICON_CONFIG, { optional: true }) as
    | IconConfig
    | undefined;
  private readonly spriteService = inject(IconSpriteService);

  path = input<string>(this._cfg?.path ?? 'icons/icons.svg#');
  classes = input<string>(this._cfg?.classes ?? '');
  icon = input.required<string>();
  size = input<number>(this._cfg?.size ?? 24);
  width = input<number>(this._cfg?.width ?? 24);
  height = input<number>(this._cfg?.height ?? 24);

  constructor() {
    effect(() => {
      const spritePath = this.path().split('#')[0];
      this.spriteService.loadSprite(spritePath);
    });
  }

  reflect_in_rtl = computed(() => {
    const isLtrOnly = this.spriteService.map().get(this.icon()) ?? false;
    return !isLtrOnly;
  });
}