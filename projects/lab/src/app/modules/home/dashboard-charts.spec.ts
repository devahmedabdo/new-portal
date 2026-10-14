import { describe, expect, it } from 'vitest';

import { CHROME, METER, SEQUENTIAL, SERIES } from '../../shared/echart/chart-palette';
import {
  AxisLabel,
  busyHours,
  countColumnsOptions,
  escapeHtml,
  heatScale,
  heatmapOptions,
  meterLevel,
  moneyOptions,
  onTimeGaugeOptions,
  rankedBarsOptions,
  sparklineOptions,
  tint,
  visitsAreaOptions,
} from './dashboard-charts';

/**
 * The chart rules, pinned. Each one is invisible when broken — a dashed
 * crosshair, a legend over a single series, a colour that moves when a
 * neighbour disappears, a doctor's name read as markup — so a spec is the only
 * thing that notices.
 */

const labels: AxisLabel[] = ['a', 'b', 'c'].map((d) => ({ short: d, long: `day ${d}` }));

// The options are plain objects; reading them needs no ECharts types.
type Loose = Record<string, any>;
const opts = (value: unknown) => value as Loose;

describe('the visits chart', () => {
  it('is one 2px line over a fading wash, its peak the only label', () => {
    const o = opts(visitsAreaOptions('light', labels, [3, 5, 2], 'Visits'));
    const [series] = o['series'];
    expect(series.type).toBe('line');
    expect(series.lineStyle.width).toBe(2);
    expect(series.showSymbol).toBe(false);
    // The wash fades from the series hue to nothing.
    const stops = series.areaStyle.color.colorStops;
    expect(stops[0].color).toBe(tint(SERIES.light[0], 0.22));
    expect(stops[1].color).toBe(tint(SERIES.light[0], 0));
    expect(series.markPoint.data).toEqual([{ type: 'max' }]);
    // Markers ringed in the surface colour.
    expect(series.itemStyle.borderColor).toBe(CHROME.light.surface);
  });

  it('keeps chrome recessive: solid hairline grid, solid crosshair, no legend for one series', () => {
    const o = opts(visitsAreaOptions('light', labels, [3, 5, 2], 'Visits'));
    expect(o['yAxis'].splitLine.lineStyle.type).toBe('solid');
    expect(o['tooltip'].axisPointer.lineStyle.type).toBe('solid');
    expect(o['legend']).toBeUndefined();
  });

  it('says the long date in the tooltip, value first', () => {
    const o = opts(visitsAreaOptions('light', labels, [3, 5, 2], 'Visits'));
    const html: string = o['tooltip'].formatter([{ dataIndex: 1, value: 5 }]);
    expect(html).toContain('day b');
    expect(html.indexOf('<b')).toBeLessThan(html.indexOf('Visits'));
  });
});

describe('a count as columns', () => {
  const o = opts(countColumnsOptions('light', labels, [0, 2, 1], 'Visits'));

  it('is one series of columns, rounded at the data end, with no legend', () => {
    const [series] = o['series'];
    expect(series.type).toBe('bar');
    expect(series.itemStyle).toMatchObject({ color: SERIES.light[0], borderRadius: [4, 4, 0, 0] });
    expect(o['legend']).toBeUndefined();
  });

  it('never ticks half a visit', () => {
    expect(o['yAxis'].minInterval).toBe(1);
    expect(o['yAxis'].splitLine.lineStyle.type).toBe('solid');
  });

  it('says the long period in the tooltip, value first', () => {
    const html: string = o['tooltip'].formatter([{ dataIndex: 1, value: 2 }]);
    expect(html).toContain('day b');
    expect(html.indexOf('<b')).toBeLessThan(html.indexOf('Visits'));
  });
});

describe('a tile sparkline', () => {
  const color = SERIES.light[2];
  const spark = (values: number[]) =>
    opts(sparklineOptions('light', labels, values, color, 'Invoiced', (v) => `EGP ${v}`));

  it('is the figure\'s own 2px line over its wash, with no axes to read', () => {
    const o = spark([3, 5, 2]);
    const [series] = o['series'];
    expect(series.type).toBe('line');
    expect(series.lineStyle).toMatchObject({ width: 2, color });
    expect(series.areaStyle.color.colorStops[0].color).toBe(tint(color, 0.22));
    expect(o['xAxis'].show).toBe(false);
    expect(o['yAxis'].show).toBe(false);
  });

  it('marks where the figure stands now: the last point, ringed in the surface colour', () => {
    const [series] = spark([3, 5, 2])['series'];
    expect(series.markPoint.data).toEqual([{ coord: [2, 2] }]);
    expect(series.markPoint.itemStyle.borderColor).toBe(CHROME.light.surface);
  });

  it('floors at zero, and dips below it for a figure that goes negative', () => {
    const { min } = spark([3, 5, 2])['yAxis'];
    expect(min({ min: 2 })).toBe(0);
    expect(min({ min: -40 })).toBe(-40);
  });

  it('says the date and the value in the figure\'s own format, outside the tile', () => {
    const o = spark([3, 5, 2]);
    const html: string = o['tooltip'].formatter([{ dataIndex: 1, value: 5 }]);
    expect(html).toContain('day b');
    expect(html).toContain('EGP 5');
    expect(o['tooltip'].appendTo).toBe('body');
  });
});

describe('the money chart', () => {
  const money = (slots: [number, 'bar' | 'line'][]) =>
    opts(moneyOptions('dark', labels, slots.map(([slot, kind]) => ({ name: `s${slot}`, values: [1, 2, 3], slot, kind }))));

  it('keeps each entity in its own slot, whoever else is present', () => {
    // "Invoiced" keeps slot 3 even with "expenses" absent between them.
    expect(money([[0, 'bar'], [2, 'line']])['color']).toEqual([SERIES.dark[0], SERIES.dark[2]]);
  });

  it('shows a legend only for two or more series, each key shaped like its mark', () => {
    const both = money([[0, 'bar'], [2, 'line']]);
    expect(both['legend'].show).toBe(true);
    expect(both['legend'].data[0].icon).toBe('roundRect');
    // The line keeps ECharts' own key: a stroke with its dot.
    expect(both['legend'].data[1].icon).toBeUndefined();
    expect(money([[0, 'bar']])['legend'].show).toBe(false);
  });

  it('rounds columns at the data end only', () => {
    const [bar] = money([[0, 'bar']])['series'];
    expect(bar.itemStyle.borderRadius).toEqual([4, 4, 0, 0]);
    expect(bar.barMaxWidth).toBeLessThanOrEqual(24);
  });
});

describe('the busy-hours heatmap', () => {
  const week = (cells: Record<string, number>) =>
    Array.from({ length: 7 }, (_, day) => Array.from({ length: 24 }, (_, hour) => cells[`${day}:${hour}`] ?? 0));

  it('keeps only the hours the lab is busy, at least eight wide', () => {
    expect(busyHours(week({ '1:9': 2, '3:17': 1 }))).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17]);
    expect(busyHours(week({ '2:10': 4 }))).toHaveLength(8);
    expect(busyHours(week({ '2:23': 1 }))).toEqual([16, 17, 18, 19, 20, 21, 22, 23]);
  });

  it('shades magnitude on one hue, and gives zero the surface’s own neutral', () => {
    const pieces = heatScale('light', 12);
    expect(pieces[0]).toEqual({ min: 0, max: 0, color: CHROME.light.empty });
    expect(pieces.slice(1).map((p) => p.color)).toEqual([...SEQUENTIAL.light]);
    // Contiguous, and the top one reaches the maximum.
    for (let i = 2; i < pieces.length; i++) expect(pieces[i].min).toBe(pieces[i - 1].max);
    expect(pieces[pieces.length - 1].max).toBe(12);
  });

  it('reads the week top-down, cells parted by the surface', () => {
    const o = opts(heatmapOptions('light', [{ name: 'Sat', values: [1, 2] }, { name: 'Sun', values: [3, 4] }], [9, 10], 'visits'));
    expect(o['yAxis'].inverse).toBe(true);
    expect(o['yAxis'].data).toEqual(['Sat', 'Sun']);
    expect(o['series'][0].itemStyle.borderColor).toBe(CHROME.light.surface);
    expect(o['series'][0].data).toContainEqual([1, 1, 4]);
  });
});

describe('the ranked bars', () => {
  it('are one colour on a quiet track, rounded at the data end, the value at the tip in ink', () => {
    const o = opts(rankedBarsOptions('light', [{ label: 'CBC', value: 12 }, { label: 'FBS', value: 5 }], 'Orders', 'Revenue'));
    const [bar] = o['series'];
    expect(bar.itemStyle.color).toBe(SERIES.light[0]);
    expect(bar.itemStyle.borderRadius).toEqual([0, 7, 7, 0]);
    expect(bar.showBackground).toBe(true);
    // Text wears ink, never the series colour.
    expect(bar.label.color).toBe(CHROME.light.ink);
    expect(o['yAxis'].inverse).toBe(true);
  });

  it('escapes a name from the data before it reaches tooltip HTML', () => {
    const o = opts(rankedBarsOptions('light', [{ label: '<img src=x onerror=alert(1)>', value: 1 }], 'Orders', 'Revenue'));
    const html: string = o['tooltip'].formatter({ dataIndex: 0 });
    expect(html).not.toContain('<img');
    expect(html).toContain('&#60;img');
    expect(escapeHtml(`a&"'`)).toBe('a&#38;&#34;&#39;');
  });

  it('adds revenue to the tooltip only when it was sent', () => {
    const priced = opts(rankedBarsOptions('light', [{ label: 'CBC', value: 12, revenue: 780 }], 'Orders', 'Revenue'));
    expect(priced['tooltip'].formatter({ dataIndex: 0 })).toContain('780.00');
    const counted = opts(rankedBarsOptions('light', [{ label: 'CBC', value: 12 }], 'Orders', 'Revenue'));
    expect(counted['tooltip'].formatter({ dataIndex: 0 })).not.toContain('Revenue');
  });
});

describe('the on-time gauge', () => {
  it('reads its level off the share: nine in ten is good, seven a warning, less critical', () => {
    expect(meterLevel(0.93)).toBe('good');
    expect(meterLevel(0.9)).toBe('good');
    expect(meterLevel(0.75)).toBe('warning');
    expect(meterLevel(0.5)).toBe('critical');
  });

  it('fills in the level’s colour on a track of the same hue', () => {
    const [gauge] = opts(onTimeGaugeOptions('light', 87, 'warning', 'on time'))['series'];
    expect(gauge.progress.itemStyle.color).toBe(METER.light.warning.fill);
    expect(gauge.axisLine.lineStyle.color).toEqual([[1, METER.light.warning.track]]);
    expect(gauge.pointer.show).toBe(false);
    expect(gauge.data).toEqual([{ value: 87, name: 'on time' }]);
  });
});
