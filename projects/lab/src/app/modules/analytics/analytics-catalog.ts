import { PERM, PermKey } from '../../core/permissions/perm-keys';
import { AnalyticsPeriodKey, bucketDays } from './analytics-period';
import { AnalyticsReportKey, AnalyticsRow } from './data-access/analytics.models';

/**
 * Every report the laboratory has, DECLARED: what it is called, who may open
 * it, the figures at its top, its chart, and its table column by column for
 * each way it can be grouped. One page (`analytics-report-page`) draws any of
 * them from this, so adding a report is adding an entry here and its endpoint.
 *
 * Kept free of anything heavy — the routes import it to build one route per
 * report, and the sidebar to list them.
 */

/** How a cell is written. */
export type CellKind =
  /** The row's own name — `label`, `{ ar, en }` or text; `key: 'none'` reads as the grouping's `noneKey`. */
  | 'label'
  /** A `YYYY-MM-DD` or `YYYY-MM` key, written as the date or month. */
  | 'bucket'
  /** A value translated under `enumPrefix`. */
  | 'enum'
  | 'text'
  | 'count'
  | 'money'
  /** A ratio from the server (0.575), written as a percentage. */
  | 'ratio'
  /** This row's part of the column total, worked out here. */
  | 'share'
  /** A percentage stored as one (a commission rate of 3). */
  | 'rate'
  | 'hours'
  | 'minutes'
  | 'days'
  | 'years'
  | 'date'
  | 'datetime';

/** Where a cell leads, when it names something that has a page. */
export interface ReportLink {
  /** Empty for this very report — a drill-down, see `here`. */
  commands: unknown[];
  queryParams?: Record<string, string>;
  /** 'merge' keeps the query already on screen — the period and the branch — under the params given. */
  queryParamsHandling?: 'merge';
}

export interface ReportColumn {
  /** Unique within the table; defaults to `key`. Two columns may read one field (the count, and its share). */
  id: string;
  /** The row field; a dotted path reads into an object — `patient.name`. */
  key: string;
  labelKey: string;
  kind: CellKind;
  /** Drawn only when the report carries money (`report.money`). */
  money?: boolean;
  enumPrefix?: string;
  /** Hidden when every row has 0 — a payment method nobody used. */
  hideWhenZero?: boolean;
  /** The totals field printed under it; `false` for none. Defaults to `key` when the totals carry it. */
  total?: string | false;
  /** False when adding the rows up would be wrong — a count of DISTINCT patients. Exports sum the rest. */
  sums?: boolean;
  /** A doctor's name: shown with «ا.د» in front where it has no title (`doctorTitle`). */
  doctor?: boolean;
  link?: (row: AnalyticsRow) => ReportLink | null;
}

export interface ReportKpi {
  key: string;
  labelKey: string;
  kind: CellKind;
  icon: string;
  color: 'primary' | 'secondary' | 'success' | 'warning' | 'error' | 'neutral';
  hintKey?: string;
}

export type ChartFormat = 'count' | 'money' | 'hours' | 'minutes';

/** A chart drawn from the report. Its title is `lis.analytics.charts.<titleKey>`. */
export type ReportChart =
  /** Rows are the window's days or months: one or more series over them. */
  | { type: 'timeline'; titleKey: string; format: 'count' | 'money'; series: { key: string; labelKey: string; kind: 'bar' | 'line'; slot: number }[] }
  /** The rows with the most of `key`, longest bar first. */
  | { type: 'ranked'; titleKey: string; key: string; format: ChartFormat; top?: number }
  /** Every row in its own order, a column each. */
  | { type: 'columns'; titleKey: string; key: string }
  /** Columns from the totals: the aging buckets. */
  | { type: 'totals'; titleKey: string; keys: string[]; format: 'count' | 'money' };

export interface ReportGrouping {
  key: string;
  columns: ReportColumn[];
  chart?: ReportChart;
  /** `lis.analytics.none.<noneKey>` names the row of records that have none — no doctor, no branch. */
  noneKey?: string;
}

/** What a report narrows to beside the period and the branch; each is a query param of the page and the API. */
export type ReportFilter = 'test';

export interface ReportDefinition {
  key: AnalyticsReportKey;
  /** For the sidebar, which names links inline — the same words as `lis.analytics.reports.<key>.title`. */
  name: { ar: string; en: string };
  /** Which heading the hub lists it under. */
  family: 'money' | 'work';
  icon: string;
  /** ALL of them are needed: `analytics:view`, and the view of what the report reads. */
  permissions: PermKey[];
  defaultPeriod: AnalyticsPeriodKey;
  /** The page's filters beyond the period and the branch: 'test' = one test (`?test=`, sent as `testId`). */
  filters?: readonly ReportFilter[];
  kpis: ReportKpi[];
  groupings: ReportGrouping[];
}

const COLUMN = 'lis.analytics.columns.';

/** A column; its label is `lis.analytics.columns.<label ?? key>`. */
function c(key: string, kind: CellKind, extra: Partial<ReportColumn> & { label?: string } = {}): ReportColumn {
  const { label, ...rest } = extra;
  return { id: key, key, kind, labelKey: COLUMN + (label ?? key), ...rest };
}

/** A headline figure from the totals; it shares its column's label. */
function k(
  key: string,
  kind: CellKind,
  icon: string,
  color: ReportKpi['color'],
  extra: { label?: string; hint?: string } = {},
): ReportKpi {
  return {
    key,
    kind,
    icon,
    color,
    labelKey: COLUMN + (extra.label ?? key),
    ...(extra.hint ? { hintKey: `lis.analytics.hints.${extra.hint}` } : {}),
  };
}

// ── links ───────────────────────────────────────────────────────────────────

const idOf = (value: unknown): string | null => (value == null ? null : String((value as { _id?: unknown })._id ?? value));

const patientRow = (row: AnalyticsRow): ReportLink | null =>
  row.key && row.key !== 'none' ? { commands: ['/patients', row.key] } : null;
const patientOf = (row: AnalyticsRow): ReportLink | null => {
  const id = idOf(row['patient']);
  return id ? { commands: ['/patients', id] } : null;
};
const visitOf = (row: AnalyticsRow): ReportLink | null => {
  const id = idOf(row['visit']);
  return id ? { commands: ['/visits'], queryParams: { selected: id } } : null;
};
const doctorRow = (row: AnalyticsRow): ReportLink | null =>
  row.key && row.key !== 'none' ? { commands: ['/doctors', row.key] } : null;
/** A row that names its doctor by `doctorId` (the assistants report) → his page. */
const doctorOf = (row: AnalyticsRow): ReportLink | null => {
  const id = row['doctorId'];
  return id && id !== 'none' ? { commands: ['/doctors', String(id)] } : null;
};

/** This very report again, narrowed — the period and the branch on screen kept. */
const here = (queryParams: Record<string, string>): ReportLink => ({ commands: [], queryParams, queryParamsHandling: 'merge' });
/** A test's row → the patients who had it, in the same period. */
const testPatients = (row: AnalyticsRow): ReportLink | null =>
  row.key && row.key !== 'none' ? here({ test: row.key, groupBy: 'visit' }) : null;
/** A day's (or month's) row → what was ordered on it, patient by patient; a test picked stays picked. */
const bucketPatients = (row: AnalyticsRow): ReportLink | null => {
  const days = bucketDays(row.key);
  return days ? here({ period: 'custom', from: days.from, to: days.to, groupBy: 'visit' }) : null;
};

// ── shared column sets ──────────────────────────────────────────────────────

const BUCKET = c('key', 'bucket', { label: 'date' });

const BILLED_FIGURES = [
  c('invoices', 'count'),
  c('subtotal', 'money'),
  c('discount', 'money'),
  c('tax', 'money', { hideWhenZero: true }),
  c('total', 'money', { label: 'billed' }),
  c('insurance', 'money'),
  c('patientShare', 'money'),
  c('paid', 'money'),
  c('remaining', 'money'),
];

const METHOD_SPLIT = [
  c('cash', 'money'),
  c('card', 'money'),
  c('bankTransfer', 'money', { hideWhenZero: true }),
  c('insurance', 'money', { label: 'insurancePayments', hideWhenZero: true }),
];

/** Where the orders stand now — each in exactly one, so the four add up to `ordered`. */
const TEST_STAGES = [
  c('waiting', 'count'),
  c('inLab', 'count'),
  c('resulted', 'count', { label: 'awaitingSignOff' }),
  c('verified', 'count', { label: 'signedOff' }),
];

const share = (key: string) => c(key, 'share', { id: `${key}Share`, label: 'share', total: false, sums: false });

// ── the reports ─────────────────────────────────────────────────────────────

export const ANALYTICS_REPORTS: readonly ReportDefinition[] = [
  // ───── money
  {
    key: 'revenue',
    name: { ar: 'الإيرادات', en: 'Revenue' },
    family: 'money',
    icon: 'chart-up',
    permissions: [PERM.analyticsView, PERM.invoicesView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('total', 'money', 'money', 'primary', { label: 'billed', hint: 'billed' }),
      k('discount', 'money', 'percent', 'warning'),
      k('insurance', 'money', 'certificate', 'secondary'),
      k('paid', 'money', 'money-in', 'success', { hint: 'paid' }),
      k('remaining', 'money', 'hour-glass', 'error'),
    ],
    groupings: [
      {
        key: 'period',
        columns: [BUCKET, ...BILLED_FIGURES],
        chart: {
          type: 'timeline',
          titleKey: 'billedAndPaid',
          format: 'money',
          series: [
            { key: 'total', labelKey: COLUMN + 'billed', kind: 'bar', slot: 1 },
            { key: 'paid', labelKey: COLUMN + 'paid', kind: 'line', slot: 0 },
          ],
        },
      },
      {
        key: 'branch',
        noneKey: 'branch',
        columns: [c('label', 'label', { label: 'branch' }), ...BILLED_FIGURES],
        chart: { type: 'ranked', titleKey: 'billedByBranch', key: 'total', format: 'money' },
      },
    ],
  },
  {
    key: 'collections',
    name: { ar: 'التحصيلات', en: 'Collections' },
    family: 'money',
    icon: 'money-in',
    permissions: [PERM.analyticsView, PERM.paymentsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('amount', 'money', 'money-in', 'success', { label: 'collected' }),
      k('count', 'count', 'bills', 'primary', { label: 'payments' }),
      k('cash', 'money', 'wallet', 'secondary'),
      k('card', 'money', 'pos', 'neutral'),
      k('voidedAmount', 'money', 'undo', 'error', { label: 'voided', hint: 'voided' }),
    ],
    groupings: [
      {
        key: 'method',
        columns: [
          c('key', 'enum', { label: 'method', enumPrefix: 'lis.paymentMethod.' }),
          c('count', 'count', { label: 'payments' }),
          c('amount', 'money', { label: 'collected' }),
          share('amount'),
        ],
        chart: { type: 'ranked', titleKey: 'collectedByMethod', key: 'amount', format: 'money' },
      },
      {
        key: 'cashier',
        noneKey: 'user',
        columns: [
          c('label', 'label', { label: 'cashier' }),
          c('username', 'text'),
          c('count', 'count', { label: 'payments' }),
          ...METHOD_SPLIT,
          c('amount', 'money', { label: 'collected' }),
        ],
        chart: { type: 'ranked', titleKey: 'collectedByCashier', key: 'amount', format: 'money' },
      },
      {
        key: 'period',
        columns: [BUCKET, c('count', 'count', { label: 'payments' }), ...METHOD_SPLIT, c('amount', 'money', { label: 'collected' })],
        chart: {
          type: 'timeline',
          titleKey: 'collectedByDay',
          format: 'money',
          series: [{ key: 'amount', labelKey: COLUMN + 'collected', kind: 'bar', slot: 0 }],
        },
      },
    ],
  },
  {
    key: 'outstanding',
    name: { ar: 'أرصدة المرضى', en: 'Patient balances' },
    family: 'money',
    icon: 'hour-glass',
    permissions: [PERM.analyticsView, PERM.invoicesView],
    defaultPeriod: 'thisYear',
    kpis: [
      k('remaining', 'money', 'hour-glass', 'error', { label: 'owed', hint: 'owed' }),
      k('patients', 'count', 'users', 'primary'),
      k('invoices', 'count', 'bills', 'neutral'),
      k('d90', 'money', 'clock-alert', 'warning'),
    ],
    groupings: [
      {
        key: 'patient',
        noneKey: 'patient',
        columns: [
          c('label', 'label', { label: 'patient', link: patientRow }),
          c('code', 'text'),
          c('phone', 'text'),
          c('invoices', 'count'),
          c('due', 'money'),
          c('paid', 'money'),
          c('remaining', 'money', { label: 'owed' }),
          c('days', 'days', { label: 'oldest' }),
          c('d0_30', 'money'),
          c('d31_60', 'money'),
          c('d61_90', 'money'),
          c('d90', 'money'),
        ],
        chart: { type: 'totals', titleKey: 'aging', keys: ['d0_30', 'd31_60', 'd61_90', 'd90'], format: 'money' },
      },
      {
        key: 'invoice',
        columns: [
          c('label', 'text', { label: 'invoice' }),
          c('date', 'date'),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('visit.code', 'text', { label: 'visit', link: visitOf }),
          c('days', 'days', { label: 'age' }),
          c('due', 'money'),
          c('paid', 'money'),
          c('remaining', 'money', { label: 'owed' }),
        ],
        chart: { type: 'totals', titleKey: 'aging', keys: ['d0_30', 'd31_60', 'd61_90', 'd90'], format: 'money' },
      },
    ],
  },
  {
    key: 'insurance',
    name: { ar: 'التأمين', en: 'Insurance' },
    family: 'money',
    icon: 'certificate',
    permissions: [PERM.analyticsView, PERM.insuranceView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('coverage', 'money', 'certificate', 'primary'),
      k('awaiting', 'money', 'hour-glass', 'warning', { hint: 'awaiting' }),
      k('paid', 'money', 'money-in', 'success', { label: 'claimsPaid' }),
      k('rejected', 'money', 'circle-error', 'error'),
    ],
    groupings: [
      {
        key: 'company',
        noneKey: 'company',
        columns: [
          c('label', 'label', { label: 'company' }),
          c('code', 'text'),
          c('invoices', 'count'),
          c('total', 'money', { label: 'billed' }),
          c('coverage', 'money'),
          c('patientShare', 'money'),
          c('claims', 'count'),
          c('pending', 'money'),
          c('submitted', 'money'),
          c('approved', 'money'),
          c('rejected', 'money'),
          c('paid', 'money', { label: 'claimsPaid' }),
          c('awaiting', 'money'),
        ],
        chart: { type: 'ranked', titleKey: 'coverageByCompany', key: 'coverage', format: 'money' },
      },
    ],
  },
  {
    key: 'discounts',
    name: { ar: 'الخصومات', en: 'Discounts' },
    family: 'money',
    icon: 'coupon',
    permissions: [PERM.analyticsView, PERM.invoicesView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('discount', 'money', 'percent', 'warning'),
      k('invoices', 'count', 'coupon', 'primary', { label: 'discounted', hint: 'discounted' }),
      k('rate', 'ratio', 'chart-up', 'neutral', { label: 'discountRate', hint: 'discountRate' }),
    ],
    groupings: [
      {
        key: 'invoice',
        columns: [
          c('label', 'text', { label: 'invoice' }),
          c('date', 'date'),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('visit.code', 'text', { label: 'visit', link: visitOf }),
          // The totals measure the discount against EVERYTHING billed; under
          // these columns, which list discounted invoices only, they would mislead.
          c('subtotal', 'money', { total: false }),
          c('discount', 'money'),
          c('rate', 'ratio', { total: false }),
          c('total', 'money', { label: 'billed', total: false }),
        ],
      },
      {
        key: 'period',
        columns: [
          BUCKET,
          c('invoices', 'count', { label: 'discounted' }),
          c('subtotal', 'money', { total: false }),
          c('discount', 'money'),
          c('rate', 'ratio', { total: false }),
        ],
        chart: {
          type: 'timeline',
          titleKey: 'discountByDay',
          format: 'money',
          series: [{ key: 'discount', labelKey: COLUMN + 'discount', kind: 'bar', slot: 3 }],
        },
      },
    ],
  },
  {
    key: 'doctors',
    name: { ar: 'الأطباء المحوِّلون', en: 'Referring doctors' },
    family: 'money',
    icon: 'user-card',
    permissions: [PERM.analyticsView, PERM.doctorsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('referred', 'count', 'user-card', 'primary', { hint: 'referred' }),
      k('doctors', 'count', 'users', 'secondary'),
      k('patients', 'count', 'user', 'neutral'),
      k('billed', 'money', 'money', 'neutral', { hint: 'referralBilled' }),
      k('commission', 'money', 'percent', 'success', { hint: 'commission' }),
    ],
    groupings: [
      {
        key: 'doctor',
        noneKey: 'doctor',
        columns: [
          c('label', 'label', { label: 'doctor', link: doctorRow, doctor: true }),
          c('specialty', 'text'),
          c('commissionRate', 'rate'),
          c('visits', 'count'),
          c('patients', 'count', { sums: false }),
          c('billed', 'money', { money: true }),
          c('commission', 'money', { money: true }),
          // What his assistant earned on the same visits, on top of him; hidden where nobody has one.
          c('assistantCommission', 'money', { money: true, hideWhenZero: true }),
        ],
        chart: { type: 'ranked', titleKey: 'visitsByDoctor', key: 'visits', format: 'count', top: 10 },
      },
    ],
  },
  {
    // The doctors' assistants — the clinic's nurse or secretary, paid by the lab on top of the doctor.
    key: 'assistants',
    name: { ar: 'عمولات مساعدي الأطباء', en: 'Doctors’ assistants' },
    family: 'money',
    icon: 'user',
    permissions: [PERM.analyticsView, PERM.doctorsView],
    defaultPeriod: 'lastMonth',
    kpis: [
      k('commission', 'money', 'percent', 'success', { label: 'assistantCommission', hint: 'assistantCommission' }),
      k('assistants', 'count', 'users', 'secondary'),
      k('visits', 'count', 'user-card', 'primary'),
      k('billed', 'money', 'money', 'neutral', { hint: 'referralBilled' }),
    ],
    groupings: [
      {
        key: 'assistant',
        columns: [
          c('label', 'label', { label: 'assistant' }),
          c('phone', 'text'),
          c('doctorName', 'text', { label: 'doctor', link: doctorOf, doctor: true }),
          // His terms now: a percentage, or a fixed amount per visit — the other a dash. Never added up.
          c('commissionRate', 'rate', { total: false, sums: false }),
          c('commissionFee', 'money', { label: 'perVisitFee', total: false, sums: false }),
          c('visits', 'count'),
          c('patients', 'count', { sums: false }),
          c('billed', 'money', { money: true }),
          c('commission', 'money', { money: true, label: 'assistantCommission' }),
        ],
        chart: { type: 'ranked', titleKey: 'commissionByAssistant', key: 'commission', format: 'money', top: 10 },
      },
      {
        key: 'visit',
        columns: [
          c('date', 'datetime'),
          c('label', 'text', { label: 'visit', link: visitOf }),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('doctorName', 'text', { label: 'doctor', link: doctorOf, doctor: true }),
          c('assistant', 'text'),
          c('billed', 'money', { money: true }),
          c('commission', 'money', { money: true, label: 'assistantCommission' }),
        ],
      },
    ],
  },

  // ───── work
  {
    key: 'tests',
    name: { ar: 'حجم التحاليل', en: 'Test volume' },
    family: 'work',
    icon: 'flask',
    permissions: [PERM.analyticsView, PERM.visitsView],
    defaultPeriod: 'thisMonth',
    filters: ['test'],
    kpis: [
      k('ordered', 'count', 'flask', 'primary'),
      k('tests', 'count', 'list', 'secondary'),
      k('patients', 'count', 'users', 'neutral'),
      k('verified', 'count', 'badge-check', 'success', { label: 'signedOff' }),
      k('revenue', 'money', 'money', 'neutral', { hint: 'testRevenue' }),
    ],
    groupings: [
      {
        key: 'test',
        noneKey: 'test',
        columns: [
          c('label', 'label', { label: 'test', link: testPatients }),
          c('code', 'text'),
          c('category.name', 'text', { label: 'category' }),
          c('ordered', 'count'),
          ...TEST_STAGES,
          share('ordered'),
          c('revenue', 'money', { money: true }),
          c('average', 'money', { label: 'averagePrice', money: true, total: false, sums: false }),
        ],
        chart: { type: 'ranked', titleKey: 'mostOrdered', key: 'ordered', format: 'count', top: 10 },
      },
      {
        key: 'category',
        noneKey: 'category',
        columns: [
          c('label', 'label', { label: 'category' }),
          c('tests', 'count'),
          c('ordered', 'count'),
          ...TEST_STAGES,
          share('ordered'),
          c('revenue', 'money', { money: true }),
        ],
        chart: { type: 'ranked', titleKey: 'orderedByCategory', key: 'ordered', format: 'count' },
      },
      {
        key: 'period',
        columns: [
          { ...BUCKET, link: bucketPatients },
          c('ordered', 'count'),
          ...TEST_STAGES,
          c('revenue', 'money', { money: true }),
        ],
        chart: {
          type: 'timeline',
          titleKey: 'orderedByDay',
          format: 'count',
          series: [{ key: 'ordered', labelKey: COLUMN + 'ordered', kind: 'bar', slot: 0 }],
        },
      },
      {
        key: 'doctor',
        noneKey: 'doctor',
        columns: [
          c('label', 'label', { label: 'doctor', doctor: true, link: doctorRow }),
          c('specialty', 'text'),
          // Distinct people: the total under it is the window's, not the column's sum.
          c('patients', 'count', { sums: false }),
          c('ordered', 'count'),
          ...TEST_STAGES,
          share('ordered'),
          c('revenue', 'money', { money: true }),
        ],
        chart: { type: 'ranked', titleKey: 'orderedByDoctor', key: 'ordered', format: 'count', top: 10 },
      },
      {
        key: 'visit',
        columns: [
          c('date', 'datetime', { label: 'orderedAt' }),
          c('label', 'text', { label: 'visit', link: visitOf }),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('doctor.name', 'text', { label: 'doctor', doctor: true }),
          c('test.name', 'text', { label: 'test' }),
          c('stage', 'enum', { enumPrefix: 'lis.analytics.stages.' }),
          c('collectedAt', 'datetime'),
          c('revenue', 'money', { money: true }),
        ],
      },
    ],
  },
  {
    key: 'turnaround',
    name: { ar: 'زمن إنجاز النتائج', en: 'Turnaround time' },
    family: 'work',
    icon: 'clock',
    permissions: [PERM.analyticsView, PERM.resultsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('verified', 'count', 'badge-check', 'primary', { label: 'signedOff' }),
      k('average', 'hours', 'clock', 'secondary', { label: 'averageWait', hint: 'averageWait' }),
      k('median', 'hours', 'clock', 'neutral', { hint: 'median' }),
      k('onTimeRate', 'ratio', 'circle-check', 'success', { label: 'onTime', hint: 'onTime' }),
      k('late', 'count', 'clock-alert', 'error'),
    ],
    groupings: [
      {
        key: 'test',
        noneKey: 'test',
        columns: [
          c('label', 'label', { label: 'test' }),
          c('code', 'text'),
          c('verified', 'count', { label: 'signedOff' }),
          c('target', 'hours'),
          c('average', 'hours', { label: 'averageWait' }),
          c('median', 'hours'),
          c('p90', 'hours'),
          c('onTimeRate', 'ratio', { label: 'onTime' }),
          c('late', 'count'),
          c('collect', 'hours'),
          c('process', 'hours'),
          c('verify', 'hours'),
        ],
        chart: { type: 'ranked', titleKey: 'slowest', key: 'average', format: 'hours', top: 10 },
      },
      {
        key: 'category',
        noneKey: 'category',
        columns: [
          c('label', 'label', { label: 'category' }),
          c('verified', 'count', { label: 'signedOff' }),
          c('average', 'hours', { label: 'averageWait' }),
          c('median', 'hours'),
          c('p90', 'hours'),
          c('onTimeRate', 'ratio', { label: 'onTime' }),
          c('late', 'count'),
          c('collect', 'hours'),
          c('process', 'hours'),
          c('verify', 'hours'),
        ],
        chart: { type: 'ranked', titleKey: 'slowest', key: 'average', format: 'hours' },
      },
    ],
  },
  {
    key: 'patients',
    name: { ar: 'المرضى', en: 'Patients' },
    family: 'work',
    icon: 'users',
    permissions: [PERM.analyticsView, PERM.patientsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('patients', 'count', 'users', 'primary'),
      k('newPatients', 'count', 'user-add', 'success', { hint: 'newPatients' }),
      k('returning', 'count', 'reload', 'secondary'),
      k('visits', 'count', 'clock', 'neutral'),
      k('averageAge', 'years', 'user', 'neutral'),
    ],
    groupings: [
      {
        key: 'age',
        noneKey: 'unknown',
        columns: [
          c('key', 'enum', { label: 'ageBand', enumPrefix: 'lis.analytics.ageBands.' }),
          c('male', 'count'),
          c('female', 'count'),
          c('patients', 'count'),
          share('patients'),
          c('visits', 'count'),
          c('newPatients', 'count'),
        ],
        chart: { type: 'columns', titleKey: 'patientsByAge', key: 'patients' },
      },
      {
        key: 'gender',
        noneKey: 'unknown',
        columns: [
          c('key', 'enum', { label: 'gender', enumPrefix: 'lis.gender.' }),
          c('patients', 'count'),
          share('patients'),
          c('visits', 'count'),
          c('newPatients', 'count'),
        ],
        chart: { type: 'ranked', titleKey: 'patientsByGender', key: 'patients', format: 'count' },
      },
      {
        key: 'period',
        columns: [BUCKET, c('visits', 'count'), c('patients', 'count', { sums: false }), c('newPatients', 'count')],
        chart: {
          type: 'timeline',
          titleKey: 'visitsByDay',
          format: 'count',
          series: [{ key: 'visits', labelKey: COLUMN + 'visits', kind: 'bar', slot: 0 }],
        },
      },
    ],
  },
  {
    key: 'staff',
    name: { ar: 'نشاط الموظفين', en: 'Staff activity' },
    family: 'work',
    icon: 'workflow',
    permissions: [PERM.analyticsView, PERM.usersView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('users', 'count', 'users', 'primary'),
      k('registered', 'count', 'clock', 'secondary'),
      k('verified', 'count', 'badge-check', 'success', { label: 'verifiedResults' }),
      k('payments', 'count', 'money-in', 'neutral'),
      k('collected', 'money', 'money', 'neutral'),
    ],
    groupings: [
      {
        key: 'user',
        noneKey: 'user',
        columns: [
          c('label', 'label', { label: 'user' }),
          c('username', 'text'),
          c('registered', 'count'),
          c('samples', 'count'),
          c('entered', 'count'),
          c('verified', 'count', { label: 'verifiedResults' }),
          c('acknowledged', 'count'),
          c('payments', 'count'),
          c('collected', 'money', { money: true }),
          c('cancellations', 'count'),
        ],
        chart: { type: 'ranked', titleKey: 'visitsByUser', key: 'registered', format: 'count', top: 10 },
      },
    ],
  },
  {
    key: 'cancellations',
    name: { ar: 'الإلغاءات', en: 'Cancellations' },
    family: 'work',
    icon: 'undo',
    permissions: [PERM.analyticsView, PERM.visitsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('visits', 'count', 'circle-error', 'error', { label: 'visitsCancelled' }),
      k('payments', 'count', 'undo', 'warning', { label: 'paymentsCancelled' }),
      k('visitsValue', 'money', 'money', 'neutral'),
      k('paymentsAmount', 'money', 'money-out', 'neutral'),
    ],
    groupings: [
      {
        key: 'record',
        columns: [
          c('kind', 'enum', { enumPrefix: 'lis.analytics.kinds.' }),
          c('label', 'text', { label: 'code' }),
          c('date', 'datetime'),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('visit.code', 'text', { label: 'visit', link: visitOf }),
          c('method', 'enum', { enumPrefix: 'lis.paymentMethod.' }),
          c('amount', 'money', { money: true, total: false }),
          c('by.name', 'text', { label: 'by' }),
          c('reason', 'text'),
        ],
      },
    ],
  },
  {
    key: 'critical',
    name: { ar: 'القيم الحرجة', en: 'Critical values' },
    family: 'work',
    icon: 'triangle-info',
    permissions: [PERM.analyticsView, PERM.criticalAlertsView],
    defaultPeriod: 'thisMonth',
    kpis: [
      k('alerts', 'count', 'triangle-info', 'error'),
      k('acknowledged', 'count', 'circle-check', 'success'),
      k('pending', 'count', 'hour-glass', 'warning'),
      k('failed', 'count', 'circle-error', 'neutral'),
      k('averageMinutes', 'minutes', 'clock', 'secondary', { hint: 'averageMinutes' }),
    ],
    groupings: [
      {
        key: 'alert',
        columns: [
          c('date', 'datetime'),
          c('patient.name', 'text', { label: 'patient', link: patientOf }),
          c('test.name', 'text', { label: 'test' }),
          c('parameter', 'text'),
          c('value', 'text'),
          c('flag', 'enum', { enumPrefix: 'lis.flag.' }),
          c('status', 'enum', { enumPrefix: 'lis.alert.' }),
          c('by.name', 'text', { label: 'acknowledgedBy' }),
          c('receivedBy', 'text'),
          c('minutes', 'minutes', { total: false }),
        ],
      },
      {
        key: 'test',
        noneKey: 'test',
        columns: [
          c('label', 'label', { label: 'test' }),
          c('code', 'text'),
          c('alerts', 'count'),
          c('acknowledged', 'count'),
          c('pending', 'count'),
          c('failed', 'count'),
          c('averageMinutes', 'minutes'),
          c('medianMinutes', 'minutes'),
        ],
        chart: { type: 'ranked', titleKey: 'alertsByTest', key: 'alerts', format: 'count', top: 10 },
      },
    ],
  },
];

export function reportDefinition(key: string | null | undefined): ReportDefinition | undefined {
  return ANALYTICS_REPORTS.find((report) => report.key === key);
}

/** A report's title and one-line description. */
export const reportTitleKey = (key: AnalyticsReportKey) => `lis.analytics.reports.${key}.title`;
export const reportDescriptionKey = (key: AnalyticsReportKey) => `lis.analytics.reports.${key}.description`;
