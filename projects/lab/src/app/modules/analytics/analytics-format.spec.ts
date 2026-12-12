import { describe, expect, it } from 'vitest';

import { ReportColumn } from './analytics-catalog';
import {
  CellContext,
  cellText,
  compareSortValues,
  exportCell,
  percentText,
  shareOf,
  sortValue,
  totalText,
} from './analytics-format';
import { analyticsWindow, bucketDays, presetDays } from './analytics-period';

/** How a report's cells and totals are written, and the windows it asks for. */

const ctx: CellContext = {
  lang: 'en',
  t: (key, params) => (params ? `${key}(${JSON.stringify(params)})` : key),
  noneLabel: 'No referring doctor',
  totals: { amount: 800, visits: 21, average: 2.2 },
  bucket: 'day',
};

const column = (key: string, kind: ReportColumn['kind'], extra: Partial<ReportColumn> = {}): ReportColumn => ({
  id: extra.id ?? key,
  key,
  kind,
  labelKey: key,
  ...extra,
});

describe('report cells', () => {
  it('names the "none" row, and a localized label in the active language', () => {
    const label = column('label', 'label');
    expect(cellText(label, { key: 'none', label: null }, ctx)).toBe('No referring doctor');
    expect(cellText(label, { key: 'b1', label: { ar: 'الشمال', en: 'North' } }, ctx)).toBe('North');
    expect(cellText(label, { key: 'b1', label: { ar: 'الشمال', en: 'North' } }, { ...ctx, lang: 'ar' })).toBe('الشمال');
  });

  it('reads a dotted path, and writes a dash for nothing', () => {
    const patient = column('patient.name', 'text');
    expect(cellText(patient, { key: 'i', patient: { name: 'Ali' } }, ctx)).toBe('Ali');
    expect(cellText(patient, { key: 'i', patient: null }, ctx)).toBe('—');
  });

  it('writes money, ratios and a row’s share — the share multiplied before dividing', () => {
    expect(cellText(column('amount', 'money'), { key: 'cash', amount: 3173.2 }, ctx)).toBe('3,173.20');
    expect(cellText(column('rate', 'ratio'), { key: 'x', rate: 0.575 }, ctx)).toBe('57.5%');
    expect(cellText(column('rate', 'ratio'), { key: 'x', rate: 1 }, ctx)).toBe('100%');
    expect(cellText(column('amount', 'share'), { key: 'cash', amount: 300 }, ctx)).toBe('37.5%');
    expect(shareOf(201, 400)).toBe(0.503);
    expect(shareOf(5, 0)).toBeNull();
    expect(percentText(0.333)).toBe('33.3%');
  });

  it('writes a commission rate as itself, and none as a dash', () => {
    expect(cellText(column('commissionRate', 'rate'), { key: 'd', commissionRate: 3 }, ctx)).toBe('3%');
    expect(cellText(column('commissionRate', 'rate'), { key: 'd', commissionRate: 0 }, ctx)).toBe('—');
  });

  it('puts a unit on hours, and translates an enum under its prefix', () => {
    expect(cellText(column('average', 'hours'), { key: 't', average: 2.5 }, ctx)).toBe('lis.analytics.units.hours({"value":2.5})');
    expect(cellText(column('key', 'enum', { enumPrefix: 'lis.paymentMethod.' }), { key: 'cash' }, ctx)).toBe('lis.paymentMethod.cash');
    expect(cellText(column('key', 'enum', { enumPrefix: 'lis.gender.' }), { key: 'none' }, ctx)).toBe('No referring doctor');
  });

  it('titles a doctor named in a list cell as it does a doctor row', () => {
    const doctor = column('doctor.name', 'text', { doctor: true });
    expect(cellText(doctor, { key: 'i1', doctor: { name: { ar: 'سامي', en: 'Sami' } } }, { ...ctx, lang: 'ar' })).toBe('ا.د سامي');
    expect(cellText(doctor, { key: 'i1', doctor: null }, ctx)).toBe('—');
  });

  it('writes a day bucket as a date, and a month as a month', () => {
    expect(cellText(column('key', 'bucket'), { key: '2026-09-29' }, ctx)).toContain('29 Sept');
    expect(cellText(column('key', 'bucket'), { key: '2026-09' }, { ...ctx, bucket: 'month' })).toBe('September 2026');
  });

  it('prints the server’s totals, "Total" first, and nothing under a share or a column that opts out', () => {
    expect(totalText(column('label', 'label'), 0, ctx)).toBe('lis.analytics.total');
    expect(totalText(column('amount', 'money'), 2, ctx)).toBe('800.00');
    expect(totalText(column('amount', 'share'), 3, ctx)).toBe('');
    expect(totalText(column('amount', 'money', { total: false }), 2, ctx)).toBe('');
    expect(totalText(column('target', 'hours'), 2, ctx)).toBe('');
  });

  it('sorts figures as numbers and nothing last, whichever way', () => {
    const visits = column('visits', 'count');
    const rows = [{ key: 'a', visits: 9 }, { key: 'b', visits: null }, { key: 'c', visits: 10 }];
    const sorted = (direction: 1 | -1) =>
      [...rows].sort((x, y) => compareSortValues(sortValue(visits, x, ctx), sortValue(visits, y, ctx), direction)).map((row) => row.key);
    expect(sorted(-1)).toEqual(['c', 'a', 'b']);
    expect(sorted(1)).toEqual(['a', 'c', 'b']);
  });

  it('exports a summable figure as a number and anything else as it reads', () => {
    expect(exportCell(column('amount', 'money'), { key: 'x', amount: 12.5 }, ctx)).toBe(12.5);
    expect(exportCell(column('patients', 'count', { sums: false }), { key: 'x', patients: 3 }, ctx)).toBe('3');
    expect(exportCell(column('rate', 'ratio'), { key: 'x', rate: 0.5 }, ctx)).toBe('50%');
    expect(exportCell(column('reason', 'text'), { key: 'x', reason: null }, ctx)).toBe('');
  });
});

describe('a report’s window', () => {
  const now = new Date(2026, 9, 15, 13, 0); // 15 October 2026, local

  it('asks for a preset from local midnight to the midnight after its last day', () => {
    const window = analyticsWindow('thisMonth', null, now, 'Africa/Cairo')!;
    expect(new Date(window.from).getTime()).toBe(new Date(2026, 9, 1).getTime());
    expect(new Date(window.to).getTime()).toBe(new Date(2026, 9, 16).getTime());
    expect(window.tz).toBe('Africa/Cairo');
  });

  it('reads a custom range of days both ends included, and backwards as forwards', () => {
    const window = analyticsWindow('custom', { from: '2026-09-30', to: '2026-09-01' }, now, 'UTC')!;
    expect(new Date(window.from).getTime()).toBe(new Date(2026, 8, 1).getTime());
    expect(new Date(window.to).getTime()).toBe(new Date(2026, 9, 1).getTime());
  });

  it('asks for nothing until both days are picked, or past the 400 days the server answers', () => {
    expect(analyticsWindow('custom', { from: '2026-09-01', to: null }, now)).toBeNull();
    expect(analyticsWindow('custom', { from: '2024-01-01', to: '2026-01-01' }, now)).toBeNull();
  });

  it('turns a day or a month row into the custom range it covers', () => {
    expect(bucketDays('2026-09-29')).toEqual({ from: '2026-09-29', to: '2026-09-29' });
    expect(bucketDays('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' });
    expect(bucketDays('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(bucketDays('none')).toBeNull();
  });

  it('opens a custom range on the days the preset covered', () => {
    expect(presetDays('lastMonth', now)).toEqual({ from: '2026-09-01', to: '2026-09-30' });
  });
});
