import { Pipe, PipeTransform, inject } from '@angular/core';
import { LangService } from '@space/core-translate';

const MINUTE = 60;
const HOUR = MINUTE * 60;
const DAY = HOUR * 24;
const WEEK = DAY * 7;
const MONTH = DAY * 30;
const YEAR = DAY * 365;

/**
 * "منذ ٣ ساعات" — a timestamp as elapsed time.
 *
 * A notification is read against NOW: "منذ دقيقتين" is what tells somebody a
 * machine stopped while they were walking to the office, and an absolute
 * `2026-09-05 14:12` makes them do that subtraction in their head every time.
 * The inbox screen keeps the exact stamp; the bell, which is scanned, does not.
 *
 * Uses `Intl.RelativeTimeFormat`, so the Arabic plural rules — six forms, not
 * two — come from the platform rather than a hand-written table.
 *
 * Impure on purpose: elapsed time changes without the input changing. It is
 * only ever applied to the twelve rows the bell holds.
 */
@Pipe({ name: 'timeAgo', pure: false })
export class TimeAgoPipe implements PipeTransform {
  private readonly lang = inject(LangService);

  transform(value: string | Date | null | undefined): string {
    if (!value) return '';

    const then = new Date(value).getTime();
    if (Number.isNaN(then)) return '';

    const seconds = Math.round((then - Date.now()) / 1000);
    const magnitude = Math.abs(seconds);

    const [amount, unit] = this.split(seconds, magnitude);

    return new Intl.RelativeTimeFormat(this.lang.lang(), { numeric: 'auto' }).format(amount, unit);
  }

  private split(seconds: number, magnitude: number): [number, Intl.RelativeTimeFormatUnit] {
    if (magnitude < MINUTE) return [seconds, 'second'];
    if (magnitude < HOUR) return [Math.round(seconds / MINUTE), 'minute'];
    if (magnitude < DAY) return [Math.round(seconds / HOUR), 'hour'];
    if (magnitude < WEEK) return [Math.round(seconds / DAY), 'day'];
    if (magnitude < MONTH) return [Math.round(seconds / WEEK), 'week'];
    if (magnitude < YEAR) return [Math.round(seconds / MONTH), 'month'];
    return [Math.round(seconds / YEAR), 'year'];
  }
}
