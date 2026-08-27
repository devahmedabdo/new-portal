import { Pipe, PipeTransform, inject } from '@angular/core';
import { LangService } from '@space-core-translate';

const MINUTE = 60;
const HOUR = MINUTE * 60;
const DAY = HOUR * 24;
const WEEK = DAY * 7;
const MONTH = DAY * 30;
const YEAR = DAY * 365;

/**
 * "منذ ٣ ساعات" — a timestamp as elapsed time.
 *
 * Uses `Intl.RelativeTimeFormat`, so the Arabic plural rules (which have six
 * forms, not two) come from the platform rather than from a hand-written
 * table. The legacy app shipped its own `dateAsAgo` pipe that got them wrong
 * for 3–10.
 *
 * Impure on purpose — elapsed time changes without the input changing. It is
 * only ever applied to short, already-paginated lists.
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

    return new Intl.RelativeTimeFormat(this.lang.lang(), { numeric: 'auto' }).format(
      amount,
      unit,
    );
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
