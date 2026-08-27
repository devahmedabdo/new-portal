import { Component, computed, inject, input, output } from '@angular/core';
import { Loading } from '../loading/loading';
import { Icon } from '../icon/icon';
import { NgStyle } from '@angular/common';
import { Color } from '../../interfaces/colors';
import { BTN_CONFIG, BtnConfig } from './btn-config';
import { getColorVars } from '../../utils/color-vars.util';

@Component({
  selector: 'sa-btn',
  imports: [Loading, Icon, NgStyle],
  templateUrl: './btn.html',
  styleUrl: './btn.scss'
})
export class Btn {
  private readonly _cfg = inject(BTN_CONFIG, { optional: true }) as BtnConfig | undefined;

  classes = input<string>(this._cfg?.classes || '')
  variant = input<'primary' | 'semi-primary' | 'link' | 'edge' | ''>('')
  color = input<Color | ''>(this._cfg?.color || 'neutral')
  colorVars = computed(() => getColorVars(this.color()));

  type = input<string>(this._cfg?.type || 'button')

  disabled = input<boolean>(false);

  notify = input<number>()
  notify_class = input<string>(this._cfg?.notify_class || 'bg-error-500')

  loading = input<boolean>(this._cfg?.loading || false)
  loading_circles = input<boolean>(this._cfg?.loading_circles ?? false)


  icon = input<string>()
  icon_in_last = input<string>()
  icon_size = input<number>(this._cfg?.icon_size || 20)
  icon_in_last_size = input<number>(this._cfg?.icon_in_last_size || 20)

  clicked = output<Event>()
  handleClick(event: Event) {
    if (!this.loading()) {
      this.clicked.emit(event);
    }
  }
}
