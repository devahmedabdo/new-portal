

import { Component, computed, signal, inject, input, forwardRef, OnInit, DestroyRef, output } from '@angular/core';
import { CdkOverlayOrigin, Overlay, OverlayModule, ScrollStrategy } from '@angular/cdk/overlay';
import { DatePipe, NgClass } from '@angular/common';
import { Btn } from '../btn/btn';
import { LangPipe } from '../../pipes/lang-pipe';
import { ControlValueAccessor, NG_VALUE_ACCESSOR, } from '@angular/forms';
import { Range } from './interfaces/datepicker';
import { DatepickerService } from './services/datepicker.service';
import { Icon } from "../icon/icon";
import { OverlayService, Positions } from '../../services/overlay.service';
import { ControlLabel, } from "../sa-control/components/control-label/control-label";
import { ControlError } from "../sa-control/components/error/error";
import { DATEPICKER_CONFIG, DatepickerConfig } from './datepicker-config';
import { AppTranslateService } from '../../services/translate.service';
import { SaControlInputs } from '../sa-control/control-inputs';
import { Timepicker } from '../timepicker/timepicker';
import { SA_DATEPICKER_I18N } from '../../i18n/tokens/datepicker';
@Component({
  selector: 'sa-datepicker',
  imports: [OverlayModule, DatePipe, NgClass, CdkOverlayOrigin, Btn, LangPipe, Timepicker, Icon, ControlLabel, ControlError],
  templateUrl: './datepicker.html',
  styleUrls: ['./datepicker.scss', '../../animations/css/up-down.css'],
  providers: [
    {
      provide: NG_VALUE_ACCESSOR,
      useExisting: forwardRef(() => Datepicker),
      multi: true,
    },
    DatePipe,
    LangPipe,
  ],
})
export class Datepicker extends SaControlInputs implements ControlValueAccessor, OnInit {
  private overlay = inject(Overlay);
  overlay_s = inject(OverlayService)
  datepicker_s = inject(DatepickerService)
  translate_s = inject(AppTranslateService)
  destroy_ref = inject(DestroyRef)
  date_p = inject(DatePipe)

  private readonly _cfg = inject(DATEPICKER_CONFIG, { optional: true }) as DatepickerConfig | undefined;
  lang = inject(SA_DATEPICKER_I18N); 
  ranges = this.datepicker_s.ranges
  positions: Positions = this.overlay_s.positions
  scrollStrategy: ScrollStrategy = this.overlay.scrollStrategies.block();

  required = input<boolean>(false)
  classes = input<string>(this._cfg?.classes ?? '')
  range = input<boolean>(this._cfg?.range ?? true);
  disabled = input<boolean>(false);
  disabled_from = input<Date | null, string | null | undefined>(null, {
    transform: (date: string | null | undefined): Date | null => {
      if (!date) return null;
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      return d;
    }
  });
  disabled_to = input<Date | null, string | null | undefined>(null, {
    transform: (date: string | null | undefined): Date | null => {
      if (!date) return null;
      const d = new Date(date);
      d.setHours(0, 0, 0, 0);
      return d;
    }
  });
  can_clear = input<boolean>(false);
  show_time = input<boolean>(this._cfg?.show_time ?? false);
  icon = input<string>(this._cfg?.icon ?? 'calender');
  start_date_key = input<string>(this._cfg?.start_date_key ?? 'form');
  end_date_key = input<string>(this._cfg?.end_date_key ?? 'to');
  format = input<string>(this._cfg?.format ?? 'yyyy-MM-dd');
  placeholder = input<string>();
  from = input<Date>();
  to = input<Date>();
  selected = output<{ from: Date | null; to: Date | null } | null | Date>();

  hover = signal<Date | null>(null);
  opened = signal<boolean>(false);
  currentMonth = signal(new Date());
  start = signal<Date | null>(null);
  end = signal<Date | null>(null);
  view = signal<'calendar' | 'month' | 'year' | 'range'>('calendar');
  disabled_internal = signal<boolean>(false)
  is_disabled = computed(() => {
    return this.disabled_internal() || this.disabled()
  })
  show_clear_btn = computed(() => {
    if (!this.can_clear()) return false;
    if (this.range()) {
      return !!this.start() || !!this.end()
    }
    return !!this.start()
  })
  months = computed(() => {
    return this.lang.months
  });
  days = computed(() => {
    return this.lang.days

  });
  years = computed(() => {
    const c_year = this.currentMonth().getFullYear();
    const years = Array.from({ length: 16 }, (_, i) => c_year + i);
    return years;
  });
  calendar_grid = computed(() => {
    const month = this.currentMonth();
    const year = month.getFullYear();
    const monthIndex = month.getMonth();
    const firstDay = new Date(year, monthIndex, 1);
    const lastDay = new Date(year, monthIndex + 1, 0);
    const totalDays = lastDay.getDate();
    const startDayIndex = firstDay.getDay(); // Sunday = 0
    const prevMonthLastDay = new Date(year, monthIndex, 0);
    const prevMonthDays = prevMonthLastDay.getDate();
    const days: Date[] = [];
    // Previous month days
    for (let i = startDayIndex - 1; i >= 0; i--) {
      days.push(new Date(year, monthIndex - 1, prevMonthDays - i));
    }
    // Current month days
    for (let i = 1; i <= totalDays; i++) {
      days.push(new Date(year, monthIndex, i));
    }
    // Next month days (fill to 42 total)
    const remaining = 42 - days.length;
    for (let i = 1; i <= remaining; i++) {
      days.push(new Date(year, monthIndex + 1, i));
    }

    return days;
  });
  value: any;

  ngOnInit(): void {
    if (this.from()) this.start.set(new Date(this.from()!))
    if (this.to()) this.end.set(new Date(this.to()!))
  }
  // start control ControlValueAccessor method
  registerOnChange(fn: any): void {
    this.onChangeFn = fn;
  }
  registerOnTouched(fn: any): void {
    this.onTouchedFn = fn;
  }
  setDisabledState?(isDisabled: boolean): void {
    this.disabled_internal.set(isDisabled);
  }
  writeValue(obj: any): void {
    if (obj) {
      if (this.range()) {
        this.start.set(new Date(obj[this.start_date_key()]));
        this.end.set(new Date(obj[this.end_date_key()]));
      } else {
        this.start.set(new Date(obj));
      }
      this.currentMonth.set(this.start()!)
    } else {
      this.start.set(null);
      this.end.set(null);
    }

  }
  private onChangeFn: (value: any) => void = () => { };
  onTouchedFn: () => void = () => { };
  onChange() {
    if (this.range()) {
      this.value = {
        [this.start_date_key()]: this.format() ? this.date_p.transform(this.start(), this.format()) : this.start(),
        [this.end_date_key()]: this.format() ? this.date_p.transform(this.end(), this.format()) : this.end(),
      }
    } else {
      this.value = this.format() ? this.date_p.transform(this.start(), this.format()) : this.start()
    }
    this.selected.emit(this.value)
    this.removeError();
    this.onChangeFn(this.value);
  }
  // other Methods
  close(event?: Event) {
    const target = event?.target as HTMLElement;
    if (target && target.closest('.timepicker-backdrop-class')) {
      return;
    }
    this.opened.set(false)
    this.view.set('calendar')
    this.onTouchedFn();
  }
  set_time(h?: number, m?: number) {
    this.start.update(v => {
      if (!v) return v;
      const d = new Date(v);
      if (m !== undefined) d.setMinutes(m)
      if (h !== undefined) d.setHours(h)
      return d
    })
    this.onChange()
  }
  selectDay(day: Date) {
    if (this.start()) {
      day.setHours(this.start()?.getHours()!)
      day.setMinutes(this.start()?.getMinutes()!)
    }
    if ((this.disabled_from() && day < this.disabled_from()!) || (this.disabled_to() && day > this.disabled_to()!)) return;
    if (this.range()) {
      if (!this.start() || this.end()) {
        this.start.set(day);
        this.end.set(null);
      } else {
        const start = this.start()!;
        if (day < start) {
          this.end.set(start);
          this.start.set(day);
        } else {
          this.end.set(day);
        }
        this.close()
      }
    } else {
      this.start.set(day);
      this.close()
    }
    this.onChange()
  }
  applyPreset(r: Range) {
    this.currentMonth.set(r.from)
    this.start.set(r.from);
    this.end.set(r.to);
    this.onChange()
    this.close()
  }
  set_month(value: number, is_month: boolean = false) {
    this.currentMonth.set(new Date(this.currentMonth().getFullYear(), is_month ? value : this.currentMonth().getMonth() + value, 1));
    this.view.set('calendar')
  }
  set_year(value: number, is_year: boolean = false) {
    this.currentMonth.set(new Date(is_year ? value : this.currentMonth().getFullYear() + value, this.currentMonth().getMonth(), 1));
  }
  clear_date($event: Event) {
    $event.stopPropagation()
    this.start.set(null)
    this.end.set(null)
    this.onChange()
  }

}