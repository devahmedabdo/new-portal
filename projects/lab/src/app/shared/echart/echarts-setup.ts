/**
 * The slice of ECharts this app draws with, registered once.
 *
 * `echarts/core` plus only the charts and components used: the full build is
 * about a megabyte, this is a fraction of it. A chart type or component not
 * registered here simply renders nothing — add it here first.
 *
 * Imported dynamically by `<app-echart>`, so none of it is in the initial load.
 */
import { BarChart, GaugeChart, HeatmapChart, LineChart } from 'echarts/charts';
import {
  GridComponent,
  LegendComponent,
  MarkPointComponent,
  TooltipComponent,
  VisualMapComponent,
} from 'echarts/components';
import * as echarts from 'echarts/core';
import { LabelLayout, UniversalTransition } from 'echarts/features';
import { CanvasRenderer } from 'echarts/renderers';

echarts.use([
  LineChart,
  BarChart,
  HeatmapChart,
  GaugeChart,
  GridComponent,
  TooltipComponent,
  LegendComponent,
  VisualMapComponent,
  MarkPointComponent,
  LabelLayout,
  UniversalTransition,
  CanvasRenderer,
]);

export { echarts };
