import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { PERM } from '../../core/permissions/perm-keys';
import { ANALYTICS_REPORTS, reportDescriptionKey, reportTitleKey } from './analytics-catalog';
import { ANALYTICS_REPORT_KEYS } from './data-access/analytics.models';

/**
 * The catalogue is plain data the one report page draws from, so nothing in
 * the compiler sees a wrong key in it: transloco echoes a key it does not
 * know, and a grouping the server does not offer is a 422 nobody sees until
 * the select is used. These hold it to the bundles and to the server.
 */

/** What the server offers — `REPORT_GROUPINGS` in `apps/lab/src/modules/analytics/validation/analytics.schema.ts`. */
const SERVER_GROUPINGS: Record<string, string[]> = {
  revenue: ['period', 'branch'],
  collections: ['method', 'cashier', 'period'],
  outstanding: ['patient', 'invoice'],
  insurance: ['company'],
  discounts: ['invoice', 'period'],
  doctors: ['doctor'],
  assistants: ['assistant', 'visit'],
  tests: ['test', 'category', 'period', 'doctor', 'visit'],
  turnaround: ['test', 'category'],
  patients: ['age', 'gender', 'period'],
  staff: ['user'],
  cancellations: ['record'],
  critical: ['alert', 'test'],
};

function lookup(bundle: unknown, key: string): unknown {
  return key.split('.').reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], bundle);
}

/** Every translation key the catalogue can render. */
function keysUsed(): string[] {
  const keys = new Set<string>(['lis.analytics.title']);
  for (const report of ANALYTICS_REPORTS) {
    keys.add(reportTitleKey(report.key));
    keys.add(reportDescriptionKey(report.key));
    for (const kpi of report.kpis) {
      keys.add(kpi.labelKey);
      if (kpi.hintKey) keys.add(kpi.hintKey);
    }
    for (const grouping of report.groupings) {
      keys.add(`lis.analytics.groupBy.${grouping.key}`);
      if (grouping.noneKey) keys.add(`lis.analytics.none.${grouping.noneKey}`);
      for (const column of grouping.columns) keys.add(column.labelKey);
      const chart = grouping.chart;
      if (chart) {
        keys.add(`lis.analytics.charts.${chart.titleKey}`);
        if (chart.type === 'timeline') chart.series.forEach((series) => keys.add(series.labelKey));
        if (chart.type === 'totals') chart.keys.forEach((key) => keys.add(`lis.analytics.columns.${key}`));
        if (chart.type === 'columns') keys.add(`lis.analytics.columns.${chart.key}`);
      }
    }
  }
  return [...keys];
}

describe('the reports catalogue', () => {
  it('has one entry per report the API serves, and nothing else', () => {
    expect(ANALYTICS_REPORTS.map((report) => report.key).sort()).toEqual([...ANALYTICS_REPORT_KEYS].sort());
    expect(Object.keys(SERVER_GROUPINGS).sort()).toEqual([...ANALYTICS_REPORT_KEYS].sort());
  });

  it.each(ANALYTICS_REPORTS.map((report) => [report.key, report] as const))(
    '%s offers exactly the groupings the server accepts, its default first',
    (key, report) => {
      expect(report.groupings.map((grouping) => grouping.key)).toEqual(SERVER_GROUPINGS[key]);
    },
  );

  it('opens every report with analytics:view, plus the module it reads', () => {
    for (const report of ANALYTICS_REPORTS) {
      expect(report.permissions[0]).toBe(PERM.analyticsView);
      expect(report.permissions.length).toBeGreaterThan(1);
    }
  });

  it('gives every column of a table its own id', () => {
    for (const report of ANALYTICS_REPORTS) {
      for (const grouping of report.groupings) {
        const ids = grouping.columns.map((column) => column.id);
        expect(new Set(ids).size, `${report.key} by ${grouping.key}`).toBe(ids.length);
      }
    }
  });

  it('names every key it renders, in both languages', () => {
    const missing = keysUsed().flatMap((key) =>
      [
        ['en', enBundle],
        ['ar', arBundle],
      ].flatMap(([lang, bundle]) => (typeof lookup(bundle, key) === 'string' && lookup(bundle, key) ? [] : [`${lang}: ${key}`])),
    );
    expect(missing).toEqual([]);
  });

  it('translates every value an enum column can show', () => {
    const values: Record<string, string[]> = {
      'lis.paymentMethod.': ['cash', 'card', 'insurance', 'bank_transfer'],
      'lis.analytics.ageBands.': ['infant', '1-12', '13-17', '18-39', '40-59', '60+'],
      'lis.gender.': ['male', 'female'],
      'lis.analytics.kinds.': ['visit', 'payment'],
      'lis.flag.': ['critical_low', 'critical_high'],
      'lis.alert.': ['pending', 'acknowledged', 'failed'],
      // The server's TEST_STAGES (operational-reports.service.ts).
      'lis.analytics.stages.': ['waiting', 'inLab', 'resulted', 'verified'],
    };
    const prefixes = new Set(
      ANALYTICS_REPORTS.flatMap((report) => report.groupings.flatMap((grouping) => grouping.columns))
        .map((column) => column.enumPrefix)
        .filter((prefix): prefix is string => !!prefix),
    );
    for (const prefix of prefixes) {
      expect(values[prefix], `values for ${prefix}`).toBeDefined();
      for (const value of values[prefix]) {
        expect(lookup(enBundle, prefix + value), `en ${prefix}${value}`).toBeTruthy();
        expect(lookup(arBundle, prefix + value), `ar ${prefix}${value}`).toBeTruthy();
      }
    }
  });

  it('names the filters a report offers, in both languages', () => {
    const keys = ['lis.analytics.test', 'lis.analytics.allTests', 'lis.analytics.clearTest'];
    for (const key of keys) {
      expect(lookup(enBundle, key), `en ${key}`).toBeTruthy();
      expect(lookup(arBundle, key), `ar ${key}`).toBeTruthy();
    }
  });

  it('calls each report in the sidebar what its page calls it', () => {
    for (const report of ANALYTICS_REPORTS) {
      expect(report.name.en).toBe(lookup(enBundle, reportTitleKey(report.key)));
      expect(report.name.ar).toBe(lookup(arBundle, reportTitleKey(report.key)));
    }
  });
});
