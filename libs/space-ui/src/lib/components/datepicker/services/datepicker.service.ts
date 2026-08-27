import { inject, Injectable, signal } from "@angular/core";
import { Range } from "../interfaces/datepicker";
import { DATEPICKER_CONFIG, DatepickerConfig } from "../datepicker-config";

@Injectable({
  providedIn: "root",
})
export class DatepickerService {
  private readonly _cfg = inject(DATEPICKER_CONFIG, { optional: true }) as DatepickerConfig | undefined;
  MS_PER_DAY: number = 86400000;
  ranges = signal<Range[]>(this._cfg?.ranges ?? [
    {
      label: { ar: 'اليوم', en: 'Today' },
      from: this.today(),
      to: this.today(),
    },
    {
      label: { ar: 'امس', en: 'Yesterday' },
      from: this.daysAgo(1),
      to: this.daysAgo(1),
    },
    {
      label: { ar: 'اخر 7 ايام', en: 'Last 7 Days' },
      from: this.daysAgo(6),
      to: this.today(),
    },
    {
      label: { ar: 'اخر 30 يوما', en: 'Last 30 Days' },
      from: this.daysAgo(29),
      to: this.today(),
    },
    {
      label: { ar: 'هذا الشهر', en: 'This Month' },
      from: this.firstDayOfMonth(),
      to: this.lastDayOfMonth(0),
    },
    {
      label: { ar: 'الشهر السابق', en: 'Last Month' },
      from: this.firstDayOfMonth(-1),
      to: this.lastDayOfMonth(-1),
    },
    {
      label: { ar: 'اخر 3 اشهر', en: 'Last 3 Months' },
      from: this.firstDayOfMonth(-3),
      to: this.lastDayOfMonth(-1),
    },
  ]);
  today(): Date {
    return new Date();
  }
  daysAgo(n: number): Date {
    return new Date(Date.now() - n * this.MS_PER_DAY);
  }
  firstDayOfMonth(offset = 0): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + offset, 1);
  }
  lastDayOfMonth(offset = 0): Date {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  }
}