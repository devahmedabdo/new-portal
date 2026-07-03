import { NgStyle } from '@angular/common';
import { Component, computed, inject, input } from '@angular/core';
import { Icon } from '../icon/icon';
import { Color } from '../../interfaces/colors';
import { BADGE_CONFIG, BadgeConfig } from './badge-config';

@Component({
  selector: 'sa-badge',
  imports: [NgStyle, Icon],
  templateUrl: './badge.html',
  styleUrl: './badge.scss'
})
export class Badge {
  private readonly _cfg = inject(BADGE_CONFIG, { optional: true }) as BadgeConfig | undefined;

  classes = input<string>(this._cfg?.classes ?? '')
  full_rounded = input<boolean>(this._cfg?.full_rounded ?? false)
  icon = input<string>(this._cfg?.icon ?? '')
  color = input<Color | ''>(this._cfg?.color ?? 'primary')
  colorVars = computed(() => {
    if (!this.color()) return {};
    const c = this.color();
    return ['50', '100', '300', '400', '500', '700', '800', '900']
      .reduce((acc, n) => ({ ...acc, [`--color-${n}`]: `var(--${c}-${n})` }), {});
  });
  icon_in_last = input<string>()
}
