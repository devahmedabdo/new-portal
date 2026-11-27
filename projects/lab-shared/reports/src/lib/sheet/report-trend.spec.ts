import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';

import { ReportParameter, ReportTest, VisitReport } from '../report-design.models';
import { sampleReport } from '../sample/report-sample';
import { ReportSheet } from './report-sheet';
import { TREND_BOX, reportTrends } from './report-trend';

const hgb = { name: 'Haemoglobin', code: 'HGB', reportKey: 'HGB', value: '11.0', unit: 'g/dL', flag: 'low', normalFrom: 12, normalTo: 16, showTrend: true } as ReportParameter;
const plt = { name: 'Platelets', code: 'PLT', value: '250', unit: '10^3/µL', flag: 'normal', normalFrom: 150, normalTo: 400, showTrend: true } as ReportParameter;

// Newest first, as the API sends it.
const previous = [
  { date: '2026-03-12T09:00:00.000Z', readings: [{ label: 'HGB', code: 'HGB', value: '12.5', unit: 'g/dL', flag: 'normal' }] },
  { date: '2026-01-05T09:00:00.000Z', readings: [{ label: 'HGB', code: 'HGB', value: '13.8', unit: 'g/dL', flag: 'normal' }] },
];

const cbc = (extra: Partial<ReportTest> = {}): ReportTest =>
  ({ name: 'CBC', category: 'Haematology', sampleType: 'blood', isAmended: false, template: null, parameters: [hgb, plt], previous, ...extra }) as ReportTest;

describe('a reading\'s trend', () => {
  it('draws one chart per reading with a history, matched by code', () => {
    const trends = reportTrends(cbc());
    // PLT has no earlier value: no chart for it.
    expect(trends.map((t) => t.code)).toEqual(['HGB']);
  });

  it('draws none for a reading the analysis did not choose to chart', () => {
    const unmarked = { ...hgb, showTrend: false } as ReportParameter;
    expect(reportTrends(cbc({ parameters: [unmarked, plt] }))).toEqual([]);
  });

  it('runs oldest to newest, today last', () => {
    const [trend] = reportTrends(cbc());
    expect(trend.points.map((p) => p.value)).toEqual([13.8, 12.5, 11]);
    expect(trend.points.map((p) => p.today)).toEqual([false, false, true]);
    // Left to right across the box.
    const xs = trend.points.map((p) => p.x);
    expect(xs).toEqual([...xs].sort((a, b) => a - b));
    expect(xs[0]).toBe(TREND_BOX.padLeft);
    expect(xs.at(-1)).toBe(TREND_BOX.width - TREND_BOX.padRight);
  });

  it('keeps the band on the scale, and a falling value below it', () => {
    const [trend] = reportTrends(cbc());
    // The scale spans the values and the band (11 to 16), with room beyond both.
    expect(trend.min).toBeLessThan(11);
    expect(trend.max).toBeGreaterThan(16);
    // So the band is a strip, not the whole box.
    expect(trend.band!.y).toBeGreaterThan(0);
    expect(trend.band!.y + trend.band!.height).toBeLessThan(TREND_BOX.height);
    const today = trend.points.at(-1)!;
    // SVG y grows downward: today's 11 sits under the band's bottom (12).
    expect(today.y).toBeGreaterThan(trend.band!.y + trend.band!.height);
  });

  it('draws nothing for a value that is not a number', () => {
    const text = { ...hgb, value: 'Clotted' } as ReportParameter;
    expect(reportTrends(cbc({ parameters: [text] }))).toEqual([]);
    expect(reportTrends(cbc({ previous: [] }))).toEqual([]);
  });
});

describe('the trend on the report', () => {
  function render(test: ReportTest): HTMLElement {
    const report: VisitReport = { ...sampleReport(), tests: [test] };
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', report);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('stands in the last column, headed "Trend", beside the readings', () => {
    const host = render(cbc());
    const cell = host.querySelector('td[data-report-images]')!;
    expect(cell).not.toBeNull();
    expect(cell.querySelectorAll('[data-report-trend]')).toHaveLength(1);
    expect(cell.querySelector('[data-trend-today]')).not.toBeNull();
    expect(cell.querySelector('[data-trend-band]')).not.toBeNull();
    const headers = [...host.querySelectorAll('th')].map((th) => th.textContent?.trim());
    expect(headers.at(-1)).toBe('Trend');
  });

  it('adds no column to a report without history', () => {
    const host = render(cbc({ previous: undefined }));
    expect(host.querySelector('td[data-report-images]')).toBeNull();
  });
});

describe('the trend in colour', () => {
  function render(test: ReportTest): HTMLElement {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(ReportSheet);
    fixture.componentRef.setInput('report', { ...sampleReport(), tests: [test] } as VisitReport);
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  it('paints today by its flag — the letter stays in the flag column beside it', () => {
    const host = render(cbc());
    // HGB is low today: the report's own "low" colour.
    expect(host.querySelector('[data-trend-today]')!.getAttribute('fill')).toBe('#1d4ed8');
  });

  it('carries no caption — only the band limits and the dates as text', () => {
    const chart = render(cbc()).querySelector('[data-report-trend]')!;
    expect(chart.querySelector('figcaption')).toBeNull();
    expect([...chart.querySelectorAll('[data-trend-limit]')].map((t) => t.textContent)).toEqual(['16', '12']);
    const dates = [...chart.querySelectorAll('[data-trend-date]')].map((t) => t.textContent);
    expect(dates).toEqual(['05/01', '12/03', 'Today']);
  });

  it('prints no line for readings sent only for the chart', () => {
    const chartOnly = [{ date: '2026-03-12T09:00:00.000Z', readings: [{ label: 'HGB', code: 'HGB', value: '12.5', unit: 'g/dL', flag: 'normal', print: false }] }];
    const host = render(cbc({ previous: chartOnly }));
    expect(host.querySelectorAll('tr[data-report-previous]')).toHaveLength(0);
    // …while the chart still draws from it.
    expect(host.querySelectorAll('[data-report-trend]')).toHaveLength(1);
  });
});
