/**
 * The dashboard's charts, as ECharts options — pure, so each rule below is
 * pinned by a spec rather than by looking.
 *
 * The rules they follow (the dataviz skill's mark specs):
 * - 2px lines; an area is a soft wash fading to nothing, never a block;
 *   markers only on hover, ringed in the surface colour.
 * - Recessive chrome: solid hairline grid lines, no vertical ones, no dashes
 *   anywhere — the crosshair included.
 * - One axis per chart. Counts and money never share one: they are two charts.
 * - Text wears ink, never a series colour; a bar's value sits at its tip, and
 *   only the extreme of a line is labelled.
 * - A legend only with two or more series; one series is named by its title.
 * - Tooltips lead with the value. Anything that came from the data (a test's
 *   or a doctor's name) is escaped before it goes into tooltip HTML.
 */
import type { EChartsCoreOption } from 'echarts/core';

import { CHROME, ChartMode, METER, SEQUENTIAL, SERIES } from '../../shared/echart/chart-palette';

/** One point on the x axis: what is printed under it, and what its tooltip says. */
export interface AxisLabel {
  short: string;
  long: string;
}

const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
const money = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const compact = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });

export const formatWhole = (value: number) => whole.format(value);
export const formatMoney = (value: number) => money.format(value);
export const formatCompact = (value: number) => compact.format(value);

/** Tooltip HTML is built from strings; a name from the data is text, never markup. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

/** A colour at an opacity, for washes: `#2a78d6` + 0.2 → `rgba(42,120,214,0.2)`. */
export function tint(hex: string, alpha: number): string {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`;
}

/** The fade under a line: the series hue at the top, nothing at the baseline. */
function wash(color: string) {
  return {
    type: 'linear',
    x: 0,
    y: 0,
    x2: 0,
    y2: 1,
    colorStops: [
      { offset: 0, color: tint(color, 0.22) },
      { offset: 1, color: tint(color, 0) },
    ],
  };
}

function tooltip(mode: ChartMode, trigger: 'axis' | 'item') {
  const chrome = CHROME[mode];
  return {
    trigger,
    confine: true,
    backgroundColor: chrome.tooltip,
    borderColor: chrome.grid,
    borderWidth: 1,
    padding: [8, 12],
    textStyle: { color: chrome.ink, fontSize: 12 },
    extraCssText: 'border-radius:10px;box-shadow:0 8px 24px rgba(0,0,0,.12);',
    // The crosshair finds the X: a solid hairline, never dashed.
    axisPointer: { type: 'line', lineStyle: { color: chrome.text, width: 1, type: 'solid' } },
  };
}

/** One tooltip row: a short line key in the series colour, the value strong, the name after it. */
function row(color: string, value: string, name: string): string {
  return (
    `<div style="display:flex;align-items:center;gap:8px;margin-top:4px">` +
    `<span style="display:inline-block;width:12px;height:2px;border-radius:1px;background:${color}"></span>` +
    `<b style="font-weight:600">${escapeHtml(value)}</b><span style="opacity:.7">${escapeHtml(name)}</span></div>`
  );
}

function timeAxes(mode: ChartMode, labels: readonly AxisLabel[], formatter: (v: number) => string, boundaryGap: boolean) {
  const chrome = CHROME[mode];
  return {
    xAxis: {
      type: 'category',
      data: labels.map((label) => label.short),
      boundaryGap,
      axisLine: { lineStyle: { color: chrome.grid } },
      axisTick: { show: false },
      axisLabel: { color: chrome.text, hideOverlap: true, margin: 12 },
    },
    yAxis: {
      type: 'value',
      min: 0,
      splitNumber: 4,
      axisLabel: { color: chrome.text, formatter },
      splitLine: { lineStyle: { color: chrome.grid, type: 'solid' } },
    },
    grid: { left: 4, right: 12, top: 36, bottom: 4, containLabel: true },
  };
}

function base(mode: ChartMode): EChartsCoreOption {
  return {
    backgroundColor: 'transparent',
    animationDuration: 700,
    animationEasing: 'cubicOut',
    textStyle: { color: CHROME[mode].text },
  };
}

/** Visits per day (or month): one series, a 2px line over a fading wash, the peak labelled. */
export function visitsAreaOptions(
  mode: ChartMode,
  labels: readonly AxisLabel[],
  values: readonly number[],
  seriesName: string,
): EChartsCoreOption {
  const chrome = CHROME[mode];
  const color = SERIES[mode][0];
  return {
    ...base(mode),
    ...timeAxes(mode, labels, formatWhole, false),
    tooltip: {
      ...tooltip(mode, 'axis'),
      formatter: (params: { dataIndex: number; value: number }[]) => {
        const [point] = params;
        return (
          `<div style="opacity:.7">${escapeHtml(labels[point.dataIndex]?.long ?? '')}</div>` +
          row(color, formatWhole(point.value), seriesName)
        );
      },
    },
    series: [
      {
        name: seriesName,
        type: 'line',
        data: [...values],
        smooth: 0.35,
        showSymbol: false,
        symbol: 'circle',
        symbolSize: 9,
        lineStyle: { width: 2, color, cap: 'round' },
        itemStyle: { color, borderColor: chrome.surface, borderWidth: 2 },
        areaStyle: { color: wash(color) },
        emphasis: { focus: 'series' },
        // Label selectively: the extreme, not every point.
        markPoint: {
          symbol: 'circle',
          symbolSize: 9,
          itemStyle: { color, borderColor: chrome.surface, borderWidth: 2 },
          label: { show: true, position: 'top', distance: 6, color: chrome.ink, fontWeight: 600, fontSize: 12 },
          data: [{ type: 'max' }],
        },
      },
    ],
  };
}

/**
 * A count per period as columns — for a series too sparse for a line. One
 * patient's visits are a few months with some and many with none, and a line
 * drawn through that reads as a trend rising and falling between visits that
 * never happened. One series, so no legend: the title names it. Whole numbers
 * only on the axis — half a visit is not a tick.
 */
export function countColumnsOptions(
  mode: ChartMode,
  labels: readonly AxisLabel[],
  values: readonly number[],
  seriesName: string,
): EChartsCoreOption {
  const chrome = CHROME[mode];
  const color = SERIES[mode][0];
  const axes = timeAxes(mode, labels, formatWhole, true);
  return {
    ...base(mode),
    ...axes,
    yAxis: { ...axes.yAxis, minInterval: 1 },
    grid: { ...axes.grid, top: 16 },
    tooltip: {
      ...tooltip(mode, 'axis'),
      axisPointer: { type: 'shadow', shadowStyle: { color: tint(chrome.text, 0.08) } },
      formatter: (params: { dataIndex: number; value: number }[]) => {
        const [point] = params;
        return (
          `<div style="opacity:.7">${escapeHtml(labels[point.dataIndex]?.long ?? '')}</div>` +
          row(color, formatWhole(point.value), seriesName)
        );
      },
    },
    series: [
      {
        name: seriesName,
        type: 'bar',
        data: [...values],
        barMaxWidth: 18,
        // Rounded at the data end, square at the baseline.
        itemStyle: { color, borderRadius: [4, 4, 0, 0] },
        emphasis: { focus: 'series' },
      },
    ],
  };
}

/**
 * A headline tile's trend: the figure's line over a fading wash, no axes, the
 * latest point marked — drawn by the same library as every chart below it, so
 * it wears the same tooltip, animates the same and follows the theme. It used
 * to be a hand-drawn SVG with none of that: no value on hover, no date.
 *
 * The floor is zero, or the lowest point when a figure goes below it (the
 * net), so a loss dips under the baseline instead of being clipped. The
 * tooltip is appended to the body: inside a 48px chart it would be cut off.
 */
export function sparklineOptions(
  mode: ChartMode,
  labels: readonly AxisLabel[],
  values: readonly number[],
  color: string,
  seriesName: string,
  format: (value: number) => string,
): EChartsCoreOption {
  const chrome = CHROME[mode];
  const last = values.length - 1;
  return {
    ...base(mode),
    grid: { left: 4, right: 6, top: 6, bottom: 2 },
    xAxis: { type: 'category', show: false, boundaryGap: false, data: labels.map((label) => label.short) },
    yAxis: { type: 'value', show: false, min: (extent: { min: number }) => Math.min(0, extent.min) },
    tooltip: {
      ...tooltip(mode, 'axis'),
      confine: false,
      appendTo: 'body',
      formatter: (params: { dataIndex: number; value: number }[]) => {
        const [point] = params;
        return (
          `<div style="opacity:.7">${escapeHtml(labels[point.dataIndex]?.long ?? '')}</div>` +
          row(color, format(point.value), seriesName)
        );
      },
    },
    series: [
      {
        name: seriesName,
        type: 'line',
        data: [...values],
        smooth: 0.35,
        showSymbol: false,
        symbol: 'circle',
        symbolSize: 8,
        lineStyle: { width: 2, color, cap: 'round' },
        itemStyle: { color, borderColor: chrome.surface, borderWidth: 2 },
        areaStyle: { color: wash(color) },
        // Where the figure stands now: the last point, ringed in the surface colour.
        markPoint:
          last >= 0
            ? {
                silent: true,
                symbol: 'circle',
                symbolSize: 8,
                itemStyle: { color, borderColor: chrome.surface, borderWidth: 2 },
                label: { show: false },
                data: [{ coord: [last, values[last]] }],
              }
            : undefined,
      },
    ],
  };
}

/** A money series and the slot its entity always wears. */
export interface MoneySeries {
  name: string;
  values: readonly number[];
  /** Index into `SERIES` — fixed per entity, so a missing neighbour repaints nothing. */
  slot: number;
  /** Columns for money that moved (collected, spent); a line for what was billed. */
  kind: 'bar' | 'line';
}

/** Collected and spent as paired columns, invoiced as a line over them — all money, one axis. */
export function moneyOptions(mode: ChartMode, labels: readonly AxisLabel[], series: readonly MoneySeries[]): EChartsCoreOption {
  const chrome = CHROME[mode];
  const colors = series.map((s) => SERIES[mode][s.slot]);
  return {
    ...base(mode),
    ...timeAxes(mode, labels, formatCompact, true),
    color: colors,
    // Two or more series: a legend, each key shaped like its mark.
    legend: {
      show: series.length > 1,
      top: 0,
      left: 0,
      itemWidth: 14,
      itemHeight: 8,
      itemGap: 16,
      textStyle: { color: chrome.text },
      // Columns get a rounded box; the line keeps ECharts' own key — a stroke with its dot.
      data: series.map((s) => (s.kind === 'bar' ? { name: s.name, icon: 'roundRect' } : { name: s.name })),
    },
    tooltip: {
      ...tooltip(mode, 'axis'),
      axisPointer: { type: 'shadow', shadowStyle: { color: tint(chrome.text, 0.08) } },
      formatter: (params: { dataIndex: number; value: number; seriesIndex: number; seriesName: string }[]) =>
        `<div style="opacity:.7">${escapeHtml(labels[params[0]?.dataIndex]?.long ?? '')}</div>` +
        params.map((p) => row(colors[p.seriesIndex], formatMoney(p.value), p.seriesName)).join(''),
    },
    series: series.map((s, i) =>
      s.kind === 'bar'
        ? {
            name: s.name,
            type: 'bar',
            data: [...s.values],
            barMaxWidth: 14,
            // The surface gap between neighbouring columns.
            barGap: '15%',
            itemStyle: { color: colors[i], borderRadius: [4, 4, 0, 0] },
            emphasis: { focus: 'series' },
          }
        : {
            name: s.name,
            type: 'line',
            data: [...s.values],
            smooth: 0.35,
            showSymbol: false,
            symbol: 'circle',
            symbolSize: 9,
            z: 3,
            lineStyle: { width: 2, color: colors[i], cap: 'round' },
            itemStyle: { color: colors[i], borderColor: chrome.surface, borderWidth: 2 },
          },
    ),
  };
}

/**
 * The hours worth drawing: from the first with any visit to the last, at
 * least eight wide. A lab open 8–20 should not get twenty-four columns of
 * night.
 */
export function busyHours(matrix: readonly (readonly number[])[], minimum = 8): number[] {
  const active = Array.from({ length: 24 }, (_, hour) => hour).filter((hour) => matrix.some((r) => r[hour] > 0));
  if (!active.length) return Array.from({ length: minimum }, (_, i) => 8 + i);
  let first = active[0];
  let last = active[active.length - 1];
  while (last - first + 1 < minimum) {
    if (first > 0) first--;
    if (last - first + 1 < minimum && last < 23) last++;
  }
  return Array.from({ length: last - first + 1 }, (_, i) => first + i);
}

/**
 * Magnitude on one hue: six equal steps of the sequential ramp above zero,
 * and an empty cell in the surface's own neutral — a zero is "none", not "a
 * little". Contiguous, as `visualMap.pieces` needs.
 */
export function heatScale(mode: ChartMode, max: number): { min: number; max: number; color: string }[] {
  const ramp = SEQUENTIAL[mode];
  const pieces: { min: number; max: number; color: string }[] = [{ min: 0, max: 0, color: CHROME[mode].empty }];
  if (max <= 0) return pieces;
  const step = max / ramp.length;
  ramp.forEach((color, i) => {
    const from = i === 0 ? 0.5 : Math.floor(step * i) + 0.5;
    const to = i === ramp.length - 1 ? max : Math.floor(step * (i + 1)) + 0.5;
    if (to > from) pieces.push({ min: from, max: to, color });
  });
  return pieces;
}

/** A heatmap row: a weekday and its count per hour column. */
export interface HeatRow {
  name: string;
  values: readonly number[];
}

/** When visits arrive: weekday × hour, darker = busier, cells rounded and gapped. */
export function heatmapOptions(mode: ChartMode, rows: readonly HeatRow[], hours: readonly number[], unit: string): EChartsCoreOption {
  const chrome = CHROME[mode];
  const hourLabel = (hour: number) => `${String(hour).padStart(2, '0')}:00`;
  const max = Math.max(0, ...rows.flatMap((r) => r.values));
  const data = rows.flatMap((r, y) => r.values.map((value, x) => [x, y, value]));
  return {
    ...base(mode),
    grid: { left: 4, right: 8, top: 8, bottom: 4, containLabel: true },
    xAxis: {
      type: 'category',
      data: hours.map(hourLabel),
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chrome.text, hideOverlap: true },
      splitArea: { show: false },
    },
    yAxis: {
      type: 'category',
      data: rows.map((r) => r.name),
      // The first day at the top, as a week is read.
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chrome.text, margin: 12 },
    },
    visualMap: { type: 'piecewise', show: false, dimension: 2, pieces: heatScale(mode, max) },
    tooltip: {
      ...tooltip(mode, 'item'),
      formatter: (p: { value: [number, number, number] }) => {
        const [x, y, value] = p.value;
        return (
          `<div style="opacity:.7">${escapeHtml(rows[y]?.name ?? '')} · ${hourLabel(hours[x])}</div>` +
          `<b style="font-weight:600">${formatWhole(value)}</b> <span style="opacity:.7">${escapeHtml(unit)}</span>`
        );
      },
    },
    series: [
      {
        type: 'heatmap',
        data,
        // The surface gap between cells, and rounded cells.
        itemStyle: { borderColor: chrome.surface, borderWidth: 3, borderRadius: 6 },
        emphasis: { itemStyle: { borderColor: chrome.ink, borderWidth: 1 } },
      },
    ],
  };
}

/** A ranked bar: its label, its value, and the money behind it when the role may see money. */
export interface RankedBar {
  label: string;
  value: number;
  revenue?: number;
}

/**
 * The tests ordered most: one colour on a quiet track, the count at each tip.
 * `format` writes the value — a count by default; money or hours on a report.
 */
export function rankedBarsOptions(
  mode: ChartMode,
  bars: readonly RankedBar[],
  seriesName: string,
  revenueName: string,
  format: (value: number) => string = formatWhole,
): EChartsCoreOption {
  const chrome = CHROME[mode];
  const color = SERIES[mode][0];
  return {
    ...base(mode),
    grid: { left: 4, right: 44, top: 4, bottom: 4, containLabel: true },
    xAxis: { type: 'value', show: false, max: (v: { max: number }) => v.max },
    yAxis: {
      type: 'category',
      data: bars.map((b) => b.label),
      // Most ordered at the top.
      inverse: true,
      axisLine: { show: false },
      axisTick: { show: false },
      axisLabel: { color: chrome.ink, width: 170, overflow: 'truncate', margin: 12 },
    },
    tooltip: {
      ...tooltip(mode, 'item'),
      formatter: (p: { dataIndex: number }) => {
        const bar = bars[p.dataIndex];
        return (
          `<div style="opacity:.7">${escapeHtml(bar.label)}</div>` +
          row(color, format(bar.value), seriesName) +
          (bar.revenue !== undefined ? row(color, formatMoney(bar.revenue), revenueName) : '')
        );
      },
    },
    series: [
      {
        name: seriesName,
        type: 'bar',
        data: bars.map((b) => b.value),
        barMaxWidth: 14,
        // Rounded at the data end, square at the baseline.
        itemStyle: { color, borderRadius: [0, 7, 7, 0] },
        showBackground: true,
        backgroundStyle: { color: chrome.empty, borderRadius: [0, 7, 7, 0] },
        label: {
          show: true,
          position: 'right',
          distance: 8,
          color: chrome.ink,
          fontWeight: 600,
          formatter: (p: { value: number }) => format(p.value),
        },
      },
    ],
  };
}

export type MeterLevel = keyof (typeof METER)['light'];

/** The level an on-time share falls in: nine in ten is good, seven a warning, less is critical. */
export function meterLevel(rate: number): MeterLevel {
  return rate >= 0.9 ? 'good' : rate >= 0.7 ? 'warning' : 'critical';
}

/**
 * On-time share as a gauge arc. The fill carries severity on a lighter track
 * of its own hue; the words under it say the same, so colour is never alone.
 */
export function onTimeGaugeOptions(mode: ChartMode, percent: number, level: MeterLevel, caption: string): EChartsCoreOption {
  const chrome = CHROME[mode];
  const { fill, track } = METER[mode][level];
  return {
    ...base(mode),
    series: [
      {
        type: 'gauge',
        startAngle: 210,
        endAngle: -30,
        min: 0,
        max: 100,
        radius: '94%',
        center: ['50%', '60%'],
        progress: { show: true, width: 14, roundCap: true, itemStyle: { color: fill } },
        axisLine: { roundCap: true, lineStyle: { width: 14, color: [[1, track]] } },
        pointer: { show: false },
        axisTick: { show: false },
        splitLine: { show: false },
        axisLabel: { show: false },
        anchor: { show: false },
        title: { show: true, offsetCenter: [0, '34%'], color: chrome.text, fontSize: 12 },
        detail: {
          valueAnimation: true,
          offsetCenter: [0, '-2%'],
          fontSize: 30,
          fontWeight: 600,
          color: chrome.ink,
          formatter: (value: number) => `${Math.round(value * 10) / 10}%`,
        },
        data: [{ value: percent, name: caption }],
      },
    ],
  };
}
