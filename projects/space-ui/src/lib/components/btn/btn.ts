import { Component, computed, inject, input, output } from '@angular/core';
import { Loading } from '../loading/loading';
import { Icon } from '../icon/icon';
import { NgStyle } from '@angular/common';
import { Color } from '../../interfaces/colors';
import { BTN_CONFIG, BtnConfig } from './btn-config';

@Component({
  selector: 'sa-btn',
  imports: [Loading, Icon, NgStyle],
  templateUrl: './btn.html',
  styleUrl: './btn.scss'
})
export class Btn {
  private readonly _cfg = inject(BTN_CONFIG, { optional: true }) as BtnConfig | undefined;

  classes = input<string>(this._cfg?.classes || '')
  variant = input<'primary' | 'semi-primary' | 'link' | 'edge'| ''>('primary')
  color = input<Color | ''>(this._cfg?.color || 'success')
  colorVars = computed(() => {
    if (!this.color()) return {};
    const c = this.color();
    return ['50', '100', '300', '400', '500', '700', '800', '900']
      .reduce((acc, n) => ({ ...acc, [`--color-${n}`]: `var(--${c}-${n})` }), {});
  });
  role = input<string>(this._cfg?.role || 'button')

  disabled = input<boolean>(false);

  notify = input<boolean>(this._cfg?.notify || false)
  notify_class = input<string>(this._cfg?.notify_class || 'bg-error-500')

  loading = input<boolean>(this._cfg?.loading || false)
  loading_circles = input<boolean>(this._cfg?.loading_circles ?? true)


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
