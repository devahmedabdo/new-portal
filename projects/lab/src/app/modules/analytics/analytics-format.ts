import { doctorTitle } from '@lab-shared/models';
import { LocalizedText } from '@space/core-translate';

import { formatMoney, formatWhole } from '../home/dashboard-charts';
import { CellKind, ReportColumn } from './analytics-catalog';
import { AnalyticsReport, AnalyticsRow } from './data-access/analytics.models';

/**
 * How a report's cells, totals and sort keys are written — pure, so the table,
 * the chart labels and the export all say the same thing, and a spec pins it.
 */

export interface CellContext {
  lang: 'ar' | 'en';
  /** Transloco's `translate`. */
  t: (key: string, params?: Record<string, unknown>) => string;
  /** What the "no doctor / no branch" row is called in this grouping. */
  noneLabel: string;
  totals: AnalyticsReport['totals'];
  bucket: AnalyticsReport['period']['bucket'];
}

const DASH = '—';
const NUMERIC: ReadonlySet<CellKind> = new Set([
  'count',
  'money',
  'ratio',
  'share',
  'rate',
  'hours',
  'minutes',
  'days',
  'years',
]);

export const isNumeric = (kind: CellKind): boolean => NUMERIC.has(kind);

/** Added up in an export's totals row: counts and money, unless the column says adding is wrong. */
export const isSummable = (column: ReportColumn): boolean =>
  (column.kind === 'count' || column.kind === 'money') && column.sums !== false;

/** A field by dotted path — `patient.name`. */
export function valueAt(row: AnalyticsRow, path: string): unknown {
  return path.split('.').reduce<unknown>((value, part) => (value == null ? undefined : (value as Record<string, unknown>)[part]), row);
}

/** `{ ar, en }` in the active language, falling back to the other; plain text as it is. */
export function localizedText(value: unknown, lang: 'ar' | 'en'): string {
  if (value == null || value === '') return '';
  if (typeof value === 'object') {
    const text = value as Partial<LocalizedText>;
    return (lang === 'ar' ? text.ar || text.en : text.en || text.ar) ?? '';
  }
  return String(value);
}

/** A ratio to three places as a percentage, one decimal at most: 0.575 → "57.5%". */
export function percentText(ratio: number): string {
  const tenths = Math.round(ratio * 1000);
  return `${tenths % 10 === 0 ? tenths / 10 : (tenths / 10).toFixed(1)}%`;
}

/** This row's part of the column total, as a ratio — multiplied before dividing. */
export function shareOf(value: number, total: number | null | undefined): number | null {
  if (!total) return null;
  return Math.round((value * 1000) / total) / 1000;
}

const pad = (value: number) => String(value).padStart(2, '0');
const BIDI = /[‎‏؜]/g;

/** A `YYYY-MM-DD` or `YYYY-MM` bucket as a reader writes it; `long` for a table cell or tooltip. */
export function bucketLabel(key: string, bucket: 'day' | 'month', lang: 'ar' | 'en', long: boolean): string {
  const [year, month, day] = key.split('-').map(Number);
  if (!year || !month) return key;
  const locale = lang === 'ar' ? 'ar-EG' : 'en-GB';
  const date = new Date(year, month - 1, day || 1);
  const options: Intl.DateTimeFormatOptions =
    bucket === 'month' || !day
      ? long
        ? { month: 'long', year: 'numeric' }
        : { month: 'short', year: '2-digit' }
      : long
        ? { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }
        : { day: 'numeric', month: 'short' };
  // A chart axis is drawn on a canvas, where the formatter's bidi marks print as boxes.
  return new Intl.DateTimeFormat(locale, options).format(date).replace(BIDI, '');
}

function dateText(value: unknown, withTime: boolean): string {
  if (!value) return DASH;
  const date = new Date(value as string);
  if (Number.isNaN(date.getTime())) return DASH;
  const day = `${pad(date.getDate())}/${pad(date.getMonth() + 1)}/${date.getFullYear()}`;
  return withTime ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

/** A number of `kind` with its unit. */
export function figureText(kind: CellKind, value: unknown, ctx: Pick<CellContext, 't'>): string {
  if (value == null || value === '' || Number.isNaN(Number(value))) return DASH;
  const number = Number(value);
  switch (kind) {
    case 'count':
      return formatWhole(number);
    case 'money':
      return formatMoney(number);
    case 'ratio':
    case 'share':
      return percentText(number);
    case 'rate':
      return number ? `${number}%` : DASH;
    case 'hours':
    case 'minutes':
    case 'days':
    case 'years':
      return ctx.t(`lis.analytics.units.${kind}`, { value: number });
    default:
      return String(value);
  }
}

/** What a cell says. */
export function cellText(column: ReportColumn, row: AnalyticsRow, ctx: CellContext): string {
  const value = valueAt(row, column.key);
  switch (column.kind) {
    case 'label':
      if (row.key === 'none') return ctx.noneLabel;
      if (column.doctor) return doctorTitle(localizedText(row.label, ctx.lang)) || DASH;
      return localizedText(row.label, ctx.lang) || DASH;
    case 'bucket':
      return bucketLabel(String(value), ctx.bucket, ctx.lang, true);
    case 'enum':
      if (value == null || value === '') return DASH;
      if (value === 'none') return ctx.noneLabel;
      return ctx.t(`${column.enumPrefix ?? ''}${value}`);
    case 'text':
      if (column.doctor) return doctorTitle(localizedText(value, ctx.lang)) || DASH;
      return localizedText(value, ctx.lang) || DASH;
    case 'date':
      return dateText(value, false);
    case 'datetime':
      return dateText(value, true);
    case 'share':
      return figureText('share', shareOf(Number(value) || 0, ctx.totals[column.key]), ctx);
    default:
      return figureText(column.kind, value, ctx);
  }
}

/** What the totals row says under a column: the server's own total, or nothing. */
export function totalText(column: ReportColumn, index: number, ctx: CellContext): string {
  if (index === 0) return ctx.t('lis.analytics.total');
  if (column.total === false || column.kind === 'share') return '';
  const value = ctx.totals[column.total ?? column.key];
  if (value === undefined || !isNumeric(column.kind)) return '';
  return figureText(column.kind, value, ctx);
}

/** What a column sorts by: the number itself, or the text as read. Null sorts last either way. */
export function sortValue(column: ReportColumn, row: AnalyticsRow, ctx: CellContext): number | string | null {
  if (column.kind === 'bucket') return row.key;
  if (column.kind === 'date' || column.kind === 'datetime') {
    const time = new Date(valueAt(row, column.key) as string).getTime();
    return Number.isNaN(time) ? null : time;
  }
  if (isNumeric(column.kind)) {
    const value = valueAt(row, column.key);
    return value == null || value === '' ? null : Number(value);
  }
  const text = cellText(column, row, ctx);
  return text === DASH ? null : text;
}

export function compareSortValues(a: number | string | null, b: number | string | null, direction: 1 | -1): number {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  const order = typeof a === 'number' && typeof b === 'number' ? a - b : String(a).localeCompare(String(b));
  return order * direction;
}

/** A cell as an export writes it: summable figures as numbers (so a sheet can add them), the rest as read. */
export function exportCell(column: ReportColumn, row: AnalyticsRow, ctx: CellContext): string | number {
  if (isSummable(column)) {
    const value = Number(valueAt(row, column.key));
    return Number.isFinite(value) ? value : 0;
  }
  const text = cellText(column, row, ctx);
  return text === DASH ? '' : text;
}
