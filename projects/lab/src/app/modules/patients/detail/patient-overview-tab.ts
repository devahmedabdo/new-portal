import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { Loading } from '@space/ui';

import {
  CHROME,
  ChartMode,
  darkModeSignal,
  ORDINAL,
  PAYMENT_METHOD_ORDER,
  SERIES,
  VISIT_PIPELINE,
} from '../../../shared/echart/chart-palette';
import { EChart } from '../../../shared/echart/echart';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import {
  AxisLabel,
  countColumnsOptions,
  formatMoney,
  formatWhole,
  MoneySeries,
  moneyOptions,
} from '../../home/dashboard-charts';
import {
  PatientHistory,
  historyWindow,
  liveInvoices,
  paymentDate,
  livePayments,
  paymentsByMethod,
  percentOf,
  sumByBucket,
  visitsByStatus,
} from '../data-access/patient-history';

/** One line of a part-to-whole breakdown: its label, its figure and its share. */
interface Share {
  key: string;
  label: string;
  /** Already formatted. */
  shown: string;
  /** 0–1, for the bar's width. */
  share: number;
  /** Already formatted, worked out from the figures themselves — see `percentOf`. */
  percent: string;
  color: string;
}

/** Arabic `Intl` puts bidi marks in dates; a canvas lays text out left to right and prints them wrong. */
const plainText = (value: string): string => value.replace(/[‎‏؜]/g, '');

/**
 * The patient at a glance: what they were billed and paid over time, how often
 * they came, where their visits stand and how they pay.
 *
 * Drawn from the page's one read of the history, and built on the dashboard's
 * own chart builders and palette — so "collected" is the same colour here as
 * on the home screen, and a payment method keeps its colour whichever others
 * the patient used. Each chart has its table view underneath.
 *
 * The money chart sets the patient's SHARE of each invoice (what insurance did
 * not cover) against what they paid, by the month the invoice was issued and
 * the month the money was taken. Cancelled invoices are left out: a cancel
 * leaves the figures on the record, but nobody owes them.
 */
@Component({
  selector: 'app-patient-overview-tab',
  templateUrl: './patient-overview-tab.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, Loading, EChart, MoneyPipe],
})
export class PatientOverviewTab {
  readonly history = input<PatientHistory | null>(null);
  readonly loading = input(false);

  protected readonly formatWhole = formatWhole;
  protected readonly formatMoney = formatMoney;

  private readonly transloco = inject(TranslocoService);
  private readonly lang = inject(LangService);
  private readonly bundle = toSignal(this.transloco.selectTranslation(), { initialValue: null });

  private readonly dark = darkModeSignal();
  protected readonly mode = computed<ChartMode>(() => (this.dark() ? 'dark' : 'light'));

  /** The periods every chart below shares, from the first record to today. */
  protected readonly window = computed(() => {
    const history = this.history();
    if (!history) return null;
    return historyWindow([
      ...(history.visits ?? []).map((visit) => visit.createdAt),
      ...(history.invoices ?? []).map((invoice) => invoice.createdAt),
      ...(history.payments ?? []).map(paymentDate),
    ]);
  });

  protected readonly axisLabels = computed<AxisLabel[]>(() => {
    const window = this.window();
    if (!window) return [];
    const short = this.formatter({ month: 'short', year: '2-digit' });
    const long = this.formatter({ month: 'long', year: 'numeric' });
    return window.keys.map((key) => {
      if (window.bucket === 'year') return { short: key, long: key };
      const [year, month] = key.split('-').map(Number);
      const date = new Date(year, month - 1, 1);
      return { short: plainText(short.format(date)), long: long.format(date) };
    });
  });

  // ----- money ------------------------------------------------------------------

  /** Paid as columns, the patient's share as a line — the dashboard's slots for "collected" and "invoiced". */
  protected readonly moneySeries = computed<MoneySeries[]>(() => {
    const history = this.history();
    const window = this.window();
    if (!history?.invoices || !window) return [];
    const series: MoneySeries[] = [];
    if (history.payments) {
      series.push({
        name: this.tr('lis.patients.detail.overview.paid'),
        values: sumByBucket(history.payments, window, paymentDate, (payment) => payment.amount),
        slot: 0,
        kind: 'bar',
      });
    }
    series.push({
      name: this.tr('lis.patients.detail.overview.billed'),
      values: sumByBucket(liveInvoices(history.invoices), window, (invoice) => invoice.createdAt, (invoice) => invoice.patientShare),
      slot: 2,
      kind: 'line',
    });
    return series;
  });

  protected readonly moneyChart = computed(() => {
    const series = this.moneySeries();
    const anything = series.some((line) => line.values.some((value) => value !== 0));
    return anything ? moneyOptions(this.mode(), this.axisLabels(), series) : null;
  });

  // ----- visits -----------------------------------------------------------------

  protected readonly visitCounts = computed(() => {
    const visits = this.history()?.visits;
    const window = this.window();
    if (!visits || !window) return null;
    return sumByBucket(visits, window, (visit) => visit.createdAt, () => 1);
  });

  protected readonly visitsChart = computed(() => {
    const counts = this.visitCounts();
    if (!counts?.some((count) => count > 0)) return null;
    return countColumnsOptions(this.mode(), this.axisLabels(), counts, this.tr('lis.patients.detail.overview.visits'));
  });

  /** Where the patient's visits stand, in pipeline order — the ordinal ramp follows it. */
  protected readonly stages = computed<Share[]>(() => {
    const visits = this.history()?.visits;
    if (!visits?.length) return [];
    const ramp = ORDINAL[this.mode()];
    const byStatus = visitsByStatus(visits);
    const lines: Share[] = VISIT_PIPELINE.filter((status) => byStatus.get(status)).map((status) => ({
      key: status,
      label: this.tr(`lis.visit.${status}`),
      shown: formatWhole(byStatus.get(status)!),
      share: byStatus.get(status)! / visits.length,
      percent: percentOf(byStatus.get(status)!, visits.length),
      color: ramp[Math.min(VISIT_PIPELINE.indexOf(status), ramp.length - 1)],
    }));
    // Outside the pipeline, so outside its ramp: a quiet neutral.
    const cancelled = byStatus.get('cancelled');
    if (cancelled) {
      lines.push({
        key: 'cancelled',
        label: this.tr('lis.visit.cancelled'),
        shown: formatWhole(cancelled),
        share: cancelled / visits.length,
        percent: percentOf(cancelled, visits.length),
        color: CHROME[this.mode()].text,
      });
    }
    return lines;
  });

  // ----- how they pay -------------------------------------------------------------

  protected readonly paidTotal = computed(() =>
    livePayments(this.history()?.payments ?? []).reduce((sum, payment) => sum + (payment.amount || 0), 0),
  );

  protected readonly methods = computed<Share[]>(() => {
    const payments = this.history()?.payments;
    const total = this.paidTotal();
    if (!payments?.length || total <= 0) return [];
    const colors = SERIES[this.mode()];
    const byMethod = paymentsByMethod(payments);
    return PAYMENT_METHOD_ORDER.filter((method) => byMethod.get(method)).map((method) => {
      const line = byMethod.get(method)!;
      return {
        key: method,
        label: this.tr(`lis.paymentMethod.${method}`),
        shown: formatMoney(line.amount),
        share: line.amount / total,
        percent: percentOf(line.amount, total),
        color: colors[PAYMENT_METHOD_ORDER.indexOf(method)],
      };
    });
  });

  private tr(key: string, params?: Record<string, unknown>): string {
    this.bundle();
    return this.transloco.translate(key, params);
  }

  /** Latin digits in either language, as every figure in this app is printed. */
  private formatter(options: Intl.DateTimeFormatOptions): Intl.DateTimeFormat {
    return new Intl.DateTimeFormat(`${this.lang.lang()}-u-nu-latn`, options);
  }
}
