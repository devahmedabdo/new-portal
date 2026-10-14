import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { Observable } from 'rxjs';
import { Alert, Badge, Btn, Datepicker, Kpi, Loading, Option, Select } from '@space/ui';

import { ObjectId } from '../../core/models/erp.models';
import { PERM } from '../../core/permissions/perm-keys';
import { Chart } from '../../shared/chart/chart';
import { ChartData } from '../../shared/chart/chart.models';
import { lineName, productionLineNames } from './data-access/chart-labels';
import { DashboardsApi } from './data-access/dashboards.api';
import {
  CustomerProfitRow,
  ProductionDashboard,
  ProfitabilityDashboard,
  WasteDashboard,
  formatRatio,
  marginTone,
  yieldTone,
} from './data-access/dashboards.models';
import { DecimalPipe } from '@angular/common';

type Tab = 'production' | 'waste' | 'profitability';

/** `yyyy-MM-dd` in local time — the shape this app's date picker round-trips. */
function isoDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * The factory dashboards (`/dashboards`) — phase 11.
 *
 * ## Three tabs, three permissions
 *
 * Production and waste read the runs; profitability reads the sales invoices.
 * They are gated separately on the server, so a user with one and not the other
 * gets a 403 on a tab rather than on the page — which is why each tab fetches
 * on demand and renders its own error rather than the whole screen failing.
 *
 * That is also why there is no single "everything" call behind this: it would
 * need a permission that grants the whole factory.
 *
 * ## Nothing here re-derives a ratio
 *
 * `yieldPercent`, `share` and `marginPercent` all arrive computed. Recomputing
 * one from the other figures on the row is how a screen ends up disagreeing
 * with the report it is rendering — and the yield rule in particular (net of
 * recoverable waste) is subtle enough that a second implementation would get it
 * wrong.
 *
 * ## The waste bars are scaled to the LARGEST row
 *
 * Not to the total: a bar scaled to the total renders a 2% cause as two pixels,
 * indistinguishable from zero and from every other small cause. The same choice
 * as the downtime Pareto.
 */
@Component({
  selector: 'app-dashboards-page',
  templateUrl: './dashboards-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    LocalizedPipe,
    HasPermDirective,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Loading,
    Kpi,
    DecimalPipe,
    Chart,
  ],
})
export class DashboardsPage {
  protected readonly PERM = PERM;
  protected readonly formatRatio = formatRatio;
  protected readonly yieldTone = yieldTone;
  protected readonly marginTone = marginTone;

  private readonly api = inject(DashboardsApi);
  private readonly destroyRef = inject(DestroyRef);
  private readonly transloco = inject(TranslocoService);
  private readonly langService = inject(LangService);

  protected readonly tab = signal<Tab>('production');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  /** The last 30 days. The server refuses an open-ended window. */
  protected readonly from = signal<string>(
    isoDate(new Date(Date.now() - 30 * 86_400_000)),
  );
  protected readonly to = signal<string>(isoDate(new Date()));

  /** The window as the range picker carries it — the two ends stay separate
   *  because that is what the queries want. */
  protected readonly window = computed(() => ({ from: this.from(), to: this.to() }));

  /** Cleared goes back to what the screen opened on: these reports need a window. */
  protected setWindow(value: { from?: string; to?: string } | null): void {
    if (value?.from) this.from.set(value.from);
    if (value?.to) this.to.set(value.to);
  }
  protected readonly productionLineId = signal<ObjectId | null>(null);
  protected readonly partnerId = signal<ObjectId | null>(null);

  protected readonly production = signal<ProductionDashboard | null>(null);
  protected readonly waste = signal<WasteDashboard | null>(null);
  protected readonly profitability = signal<ProfitabilityDashboard | null>(null);

  protected readonly wasteRows = computed(() => this.waste()?.byType ?? []);
  protected readonly profitRows = computed<CustomerProfitRow[]>(
    () => this.profitability()?.rows ?? [],
  );

  /**
   * How many despatches in the window nobody has billed.
   *
   * Surfaced above the table rather than buried in a column, because it is the
   * explanation for every negative margin on the screen — and without it a
   * customer who simply has not been invoiced yet reads as a loss-maker.
   */
  protected readonly unbilled = computed(
    () => this.profitability()?.totals.unbilledDeliveries ?? 0,
  );

  constructor() {
    this.load();
  }

  protected setTab(tab: Tab): void {
    this.tab.set(tab);
    this.load();
  }

  protected load(): void {
    const query = {
      from: this.from(),
      to: this.to(),
      ...(this.productionLineId() ? { productionLineId: this.productionLineId()! } : {}),
      ...(this.partnerId() ? { partnerId: this.partnerId()! } : {}),
    };

    this.loading.set(true);
    this.error.set(null);

    // One tab at a time. Three aggregations over a month of production on every
    // date change is three times the work for two answers nobody is reading.
    const request: Observable<unknown> =
      this.tab() === 'production'
        ? this.api.production(query)
        : this.tab() === 'waste'
          ? this.api.waste(query)
          : this.api.customerProfitability(query);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result: any) => {
        this.loading.set(false);
        if (this.tab() === 'production') this.production.set(result);
        else if (this.tab() === 'waste') this.waste.set(result);
        else this.profitability.set(result);
      },
      error: (err: any) => {
        this.loading.set(false);
        // A 403 on one tab is expected: the three are gated separately, so a
        // production supervisor legitimately cannot see the margin tab.
        this.error.set(err?.message ?? null);
      },
    });
  }

  /** Scaled to the largest row, so small causes stay visible. See the class note. */
  protected wasteBar(quantity: number): string {
    const largest = this.wasteRows()[0]?.quantity ?? 0;
    if (!largest) return '0%';
    return `${Math.max(2, Math.round((quantity / largest) * 100))}%`;
  }

  // ----- names, not ids ------------------------------------------------------

  /**
   * The lines' names, so the chart and the table print a NAME.
   *
   * `byLine` carries `productionLineId` and no label — the aggregation groups by
   * id. These used to be the line picker's own rows, which it only fetches when
   * opened, so every column read `#fbf13e` until somebody touched the filter.
   */
  private readonly lineNames = productionLineNames();

  protected lineLabel(id: ObjectId | 'unassigned'): string {
    return lineName(this.lineNames(), id, this.transloco.translate('factory.dashboards.unassignedLine'));
  }

  // ----- charts --------------------------------------------------------------

  /**
   * Output per line — the tab's only view of shape.
   *
   * A column per line rather than a bar: the categories are few and short, and
   * the comparison is between them rather than along a ranking.
   */
  protected readonly productionChart = computed<ChartData | null>(() => {
    const rows = this.production()?.byLine ?? [];
    if (!rows.length) return null;
    return {
      categories: rows.map((row) => this.lineLabel(row.productionLineId)),
      series: [
        {
          name: this.transloco.translate('factory.dashboards.fields.produced'),
          data: rows.map((row) => Number(row.produced) || 0),
        },
      ],
    };
  });

  /**
   * Margin per customer, worst first — the order the server sent.
   *
   * Never re-sorted here. A negative bar is the point of this chart, and
   * `<app-chart>` draws below zero without any help; scaling by absolute value
   * the way a hand-rolled bar had to is what loses the sign.
   */
  protected readonly marginChart = computed<ChartData | null>(() => {
    const rows = this.profitRows();
    if (!rows.length) return null;
    return {
      categories: rows.map((row) => row.name || row.code),
      series: [
        {
          name: this.transloco.translate('factory.dashboards.fields.margin'),
          data: rows.map((row) => Number(row.margin) || 0),
        },
      ],
    };
  });

  /**
   * Waste by type, kept beside the list rather than replacing it.
   *
   * The list carries the disposal cost and the recoverable badge per row; this
   * answers "what is the shape" at a glance. `localize` rather than the pipe,
   * because a computed cannot run a pipe — and it reads `lang()`, so switching
   * language redraws it.
   */
  protected readonly wasteChart = computed<ChartData | null>(() => {
    const rows = this.wasteRows();
    if (!rows.length) return null;
    const lang = this.langService.lang();
    return {
      categories: rows.map((row) => localize(row.name, lang) || row.code),
      series: [
        {
          name: this.transloco.translate('factory.dashboards.fields.totalWaste'),
          data: rows.map((row) => Number(row.quantity) || 0),
        },
      ],
    };
  });
}
