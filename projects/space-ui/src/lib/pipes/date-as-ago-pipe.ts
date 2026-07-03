import { ChangeDetectorRef, Pipe, PipeTransform } from '@angular/core';

@Pipe({
  name: 'dateAsAgo'
})
export class DateAsAgoPipe implements PipeTransform {
  private intervalId: any;

  constructor(
    private cdr: ChangeDetectorRef,
  ) { }
  lang: string = localStorage.getItem('lang') || 'ar';
  transform(
    value: any,
    isDay?: boolean,
    refreshEverySecond = false
  ): any {
    if (!value) {
      return this.lang === 'en'
        ? 'A long time ago'
        : 'منذ وقت طويل';
    }

    const date = new Date(value);
    const diffInSeconds = (Date.now() - date.getTime()) / 1000;

    if (refreshEverySecond) {
      this.startRefresh();
    } else {
      this.stopRefresh();
    }

    return isDay
      ? this.getDayCount(diffInSeconds)
      : this.getTimeString(diffInSeconds);
  }

  private getTimeString(seconds: number): string {
    const lang = this.lang === 'en' ? 'en' : 'ar';
    const isFuture = seconds < 0;
    const t = Math.abs(seconds);
    const floor = Math.floor;

    const phrases = {
      now: { en: 'just now', ar: 'الآن' },
      seconds: { en: `in ${floor(t)} seconds`, ar: `بعد ${floor(t)} ثانية` },
      minutes: { en: `in ${floor(t / 60)} minutes`, ar: `بعد ${floor(t / 60)} دقيقة` },
      hours: { en: `in ${floor(t / 3600)} hours`, ar: `بعد ${floor(t / 3600)} ساعة` },
      days: { en: `in ${floor(t / 86400)} days`, ar: `بعد ${floor(t / 86400)} يوما` },
      months: { en: `in ${floor(t / (86400 * 30))} months`, ar: `بعد ${floor(t / (86400 * 30))} شهرا` },
      years: { en: `in ${floor(t / (86400 * 365))} years`, ar: `بعد ${floor(t / (86400 * 365))} سنة` },

      ago_seconds: { en: `${floor(t)} seconds ago`, ar: `منذ ${floor(t)} ثانية` },
      ago_minutes: { en: `${floor(t / 60)} minutes ago`, ar: `منذ ${floor(t / 60)} دقيقة` },
      ago_hours: { en: `${floor(t / 3600)} hours ago`, ar: `منذ ${floor(t / 3600)} ساعة` },
      ago_days: { en: `${floor(t / 86400)} days ago`, ar: `منذ ${floor(t / 86400)} يوما` },
      ago_months: { en: `${floor(t / (86400 * 30))} months ago`, ar: `منذ ${floor(t / (86400 * 30))} شهرا` },
      ago_years: { en: `${floor(t / (86400 * 365))} years ago`, ar: `منذ ${floor(t / (86400 * 365))} سنة` },
    };

    if (t < 60) return isFuture ? phrases.seconds[lang] : phrases.now[lang];
    else if (t < 3600) return isFuture ? phrases.minutes[lang] : phrases.ago_minutes[lang];
    else if (t < 86400) return isFuture ? phrases.hours[lang] : phrases.ago_hours[lang];
    else if (t < 86400 * 30) return isFuture ? phrases.days[lang] : phrases.ago_days[lang];
    else if (t < 86400 * 365) return isFuture ? phrases.months[lang] : phrases.ago_months[lang];
    else return isFuture ? phrases.years[lang] : phrases.ago_years[lang];
  }

  private getDayCount(seconds: number): number {
    return Math.floor(seconds / 86400);
  }

  private startRefresh() {
    this.stopRefresh();
    this.intervalId = setInterval(() => {
      this.cdr.markForCheck();
    }, 1000);
  }

  private stopRefresh() {
    if (this.intervalId) {
      clearInterval(this.intervalId);
      this.intervalId = null;
    }
  }

  ngOnDestroy() {
    this.stopRefresh();
  }
}