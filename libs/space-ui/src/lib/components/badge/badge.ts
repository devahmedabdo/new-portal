import { Component, inject, input } from '@angular/core';
import { Icon } from '../icon/icon';
import { Color } from '../../interfaces/colors';
import { BADGE_CONFIG, BadgeConfig } from './badge-config';
import { Tone } from '../tone/tone';
import { ToneVariant } from '../tone/tone-config';

/**
 * A badge is a <sa-tone> with badge-shaped padding and an optional icon on
 * either side. It carries no colour classes of its own — every background,
 * text and border decision, light and dark, comes from the tone.
 */
@Component({
  selector: 'sa-badge',
  imports: [Tone, Icon],
  templateUrl: './badge.html',
  styleUrl: './badge.scss',
})
export class Badge {
  private readonly _cfg = inject(BADGE_CONFIG, { optional: true }) as
    | BadgeConfig
    | undefined;

  classes = input<string>(this._cfg?.classes ?? '');
  full_rounded = input<boolean>(this._cfg?.full_rounded ?? false);
  icon = input<string>(this._cfg?.icon ?? '');
  color = input<Color | ''>(this._cfg?.color ?? 'primary');
  variant = input<ToneVariant>(this._cfg?.variant ?? 'soft');
  bordered = input<boolean>(this._cfg?.bordered ?? false);
  icon_in_last = input<string>();
}
