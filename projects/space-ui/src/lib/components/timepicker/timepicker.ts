import {   CdkOverlayOrigin, ScrollStrategy, Overlay, CdkConnectedOverlay } from '@angular/cdk/overlay';
import { DatePipe, } from '@angular/common';
import { Component, forwardRef, inject, input,  output, signal, } from '@angular/core';
import { ControlValueAccessor, NG_VALUE_ACCESSOR } from '@angular/forms'; 
import { Btn } from '../btn/btn';
import { Icon } from '../icon/icon';
import { OverlayService } from '../../services/overlay.service';
import { ControlError } from '../sa-control/components/error/error';
import { ControlLabel } from '../sa-control/components/control-label/control-label';
import { SaControlInputs } from '../sa-control/control-inputs';
import { TIMEPICKER_CONFIG, TimePickerConfig } from './timepicker-config';
import { SA_TIMEPICKER_I18N } from '../../i18n/tokens/timepicker';

@Component({
  selector: 'sa-timepicker',
  imports: [  DatePipe, CdkOverlayOrigin, Btn,CdkConnectedOverlay,   ControlError, ControlLabel, Icon],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Timepicker),
      multi: true,
    },
    DatePipe
  ],
  templateUrl: './timepicker.html',
  styleUrls: ['./timepicker.scss', '../../animations/css/up-down.css'],

})
export class Timepicker extends SaControlInputs implements ControlValueAccessor {
  private readonly _cfg = inject(TIMEPICKER_CONFIG, { optional: true }) as TimePickerConfig | undefined;
  lang = inject(SA_TIMEPICKER_I18N)

  private date_p = inject(DatePipe);
  private overlay = inject(Overlay);
  private overlay_s = inject(OverlayService)

  format = input<string>(this._cfg?.format ?? 'hh:mm')
  required = input<boolean>(false)
  classes = input<string>(this._cfg?.classes ?? '')
  disabled = input<boolean>(false);
  can_clear = input<boolean>(false);
  icon = input<string>(this._cfg?.icon ?? 'clock');

  placeholder = input<string>(this.lang.placeholder);
  show_secondes = input<boolean>(this._cfg?.show_secondes ?? false);
  show_now = input<boolean>(this._cfg?.show_now ?? false);

  set_hours = output<number>()
  set_minutes = output<number>()
  set_seconds = output<number>()


  positions: any = this.overlay_s.positions
  scrollStrategy: ScrollStrategy = this.overlay.scrollStrategies.block();

  opened = signal<boolean>(false)
  hours = Array.from({ length: 24 })
  minutes = Array.from({ length: 60 })
  secondes = Array.from({ length: 60 })
  disabled_internal = signal<boolean>(false)
  value: any;
  time = signal<Date | null>(null);

  // start control ControlValueAccessor method
  writeValue(obj: string | null): void {
    if (!obj) {
      this.time.set(null);
      return;
    }
    const [h, m, s] = obj.split(':');

    this.time.set(new Date(`${new Date().toISOString().split('T')[0]}T${h}:${m ?? '00'}:${s ?? '00'}`));
  }

  private onChangeFn: (value: any) => void = () => { };
  onTouchedFn: () => void = () => { };
  onChange() {
    this.value = this.time()
    let value = null
    if (this.time()) {
      value = this.date_p.transform(this.time(), this.format())
    }
    this.onChangeFn(value);
  }
  registerOnChange(fn: any): void {
    this.onChangeFn = fn;
  }
  registerOnTouched(fn: any): void {
    this.onTouchedFn = fn;
  }
  setDisabledState?(isDisabled: boolean): void {
    this.disabled_internal.set(isDisabled);
  }
  // other Methods

  set_to_now() {
    this.time.set(new Date())
    this.set_hours.emit(this.time()?.getHours()!)
    this.set_seconds.emit(this.time()?.getSeconds()!)
    this.set_minutes.emit(this.time()?.getMinutes()!)
    this.view_active(1)
    this.onChange()
  }


  clear_date($event: Event) {
    $event.stopPropagation()
    this.time.set(null)
    this.onChange()
  }


  close() {
    this.opened.set(false)
    this.onTouchedFn()
  }

  open() {
    this.opened.set(true)
    this.view_active(300)
  }

  view_active(delay = 300,) {
    const opt: ScrollIntoViewOptions = { behavior: 'smooth', block: 'center' }
    setTimeout(() => {
      document.querySelector('.opened-h')?.scrollIntoView(opt)
      document.querySelector('.opened-m')?.scrollIntoView(opt)
      document.querySelector('.opened-s')?.scrollIntoView(opt)
    }, delay);
  }

  setTime(h?: number, m?: number, s?: number) { 
    let selector = ''
    this.time.update((current: Date | null) => {
      const updated = new Date(current!);
      if (h !== undefined) {
        updated.setHours(h)
        this.set_hours.emit(h);
        selector = '.h-box-' + h
      } else if (m !== undefined) {
        updated.setMinutes(m)
        this.set_minutes.emit(m)
        selector = '.m-box-' + m
      } else if (s !== undefined) {
        updated.setSeconds(s)
        this.set_seconds.emit(s)
        selector = '.s-box-' + s
      }
      return updated;
    });
    document.querySelector(selector)?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    this.onChange()
  }
}