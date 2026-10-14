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
import { ActivatedRoute } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Observable } from 'rxjs';
import { LocalizedPipe } from '@space/core-translate';
import {
  Alert,
  Badge,
  Btn,
  Card,
  Column,
  Datepicker,
  Kpi,
  Loading,
  Option,
  Select,
  Table,
  Tab as TabComponent,
  Tabs,
  TooltipDirective,
} from '@space/ui';

import { FilterPanel } from '../../../shared/filter-panel/filter-panel';
import { ObjectId } from '../../../core/models/erp.models';
import { MaintenanceReportsApi } from '../data-access/maintenance.api';
import {
  DowntimeParetoRow,
  MachineUtilisationRow,
  MaintenanceSummaryReport,
  ParetoReport,
  UtilisationReport,
  availabilityTone,
  formatDuration,
  formatPercent,
} from '../data-access/maintenance.models';

/** The tabs, in the order a maintenance conversation actually goes. */
type ReportTab = 'utilisation' | 'pareto' | 'summary';

/** `yyyy-MM-dd` in local time — the shape the date picker round-trips. */
function isoDate(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/**
 * Maintenance reports (`/maintenance/reports`) — three questions in one screen.
 *
 * ## Availability and utilisation are shown side by side and never merged
 *
 * They answer different questions. Availability is about breakdowns; utilisation
 * is about whether anybody scheduled work. `runMinutes` is read from the
 * production runs, so the two are independently sourced and CAN disagree — and
 * their disagreement is the informative part. A machine at 100% available and 0%
 * utilised is idle, not healthy, and a single blended "OEE-ish" number would
 * hide exactly that.
 *
 * ## Lost production is labelled as an estimate, every time it appears
 *
 * It is nameplate capacity × unplanned hours, and nameplate is a planning
 * figure. Rendering it in the same style as a real produced quantity is the
 * "projection in a column of facts" mistake the cutting order's yield column
 * already warns about.
 *
 * ## The window is required, and it defaults to something a person chose
 *
 * The server refuses an open-ended request. The screen opens on the last 30
 * days — long enough for a Pareto to mean something, short enough that the first
 * load is not a full-table scan — and the dates are visible and editable rather
 * than implied.
 */
@Component({
  selector: 'app-maintenance-reports-page',
  templateUrl: './maintenance-reports-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    FormsModule,
    TranslocoDirective,
    LocalizedPipe,
    Card,
    Kpi,
    Table,
    Column,
    Datepicker,
    Select,
    Option,
    Btn,
    Badge,
    Alert,
    Loading,
    TooltipDirective,
    FilterPanel,
    Tabs,
    TabComponent,
  ],
})
export class MaintenanceReportsPage {
  protected readonly formatDuration = formatDuration;
  protected readonly formatPercent = formatPercent;
  protected readonly availabilityTone = availabilityTone;

  private readonly api = inject(MaintenanceReportsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly tab = signal<ReportTab>('utilisation');
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  /**
   * The last 30 days — see the class note on why it is not open-ended.
   *
   * `yyyy-MM-dd`, which is what this picker emits and accepts. An ISO string
   * with a `Z` throws "Invalid Date" the moment the screen renders.
   */
  protected readonly from = signal<string>(
    isoDate(new Date(Date.now() - 30 * 86_400_000)),
  );
  protected readonly to = signal<string>(isoDate(new Date()));
  protected readonly machineId = signal<ObjectId | null>(null);
  protected readonly productionLineId = signal<ObjectId | null>(null);

  protected readonly utilisation = signal<UtilisationReport | null>(null);
  protected readonly pareto = signal<ParetoReport | null>(null);
  protected readonly summary = signal<MaintenanceSummaryReport | null>(null);

  protected readonly rows = computed<MachineUtilisationRow[]>(
    () => this.utilisation()?.rows ?? [],
  );

  protected readonly paretoRows = computed<DowntimeParetoRow[]>(
    () => this.pareto()?.rows ?? [],
  );

  /**
   * The cumulative share, which is what makes a Pareto a Pareto.
   *
   * Running down the sorted rows: the point of the chart is finding where the
   * line crosses 80%, because those are the causes worth fixing.
   */
  protected readonly paretoWithCumulative = computed(() => {
    let running = 0;
    return this.paretoRows().map((row) => {
      running += row.share;
      return { ...row, cumulative: Math.min(1, running) };
    });
  });

  protected readonly hasRows = computed(() => this.rows().length > 0);

  /**
   * The window as the range picker carries it.
   *
   * The two ends stay as separate signals because that is what the query wants;
   * this is the one value the control round-trips, and the keys are the ones
   * the field declares.
   */
  protected readonly window = computed(() => ({ from: this.from(), to: this.to() }));

  /** Cleared goes back to the default window — the server refuses an open end. */
  protected setWindow(value: { from?: string; to?: string } | null): void {
    this.from.set(value?.from || this.defaultFrom);
    this.to.set(value?.to || this.defaultTo);
  }

  /** The window the screen opens on — what Reset goes back to. */
  private readonly defaultFrom = isoDate(new Date(Date.now() - 30 * 86_400_000));
  private readonly defaultTo = isoDate(new Date());

  /**
   * How many filters are set to something other than their default.
   *
   * The dates count as ONE between them: "the window" is a single decision, and
   * counting it twice would say two filters are set on a screen where somebody
   * moved one end of a range.
   */
  protected readonly activeFilters = computed(() => {
    let count = 0;
    if (this.from() !== this.defaultFrom || this.to() !== this.defaultTo) count += 1;
    if (this.productionLineId()) count += 1;
    if (this.machineId()) count += 1;
    return count;
  });

  protected resetFilters(): void {
    this.from.set(this.defaultFrom);
    this.to.set(this.defaultTo);
    this.productionLineId.set(null);
    this.machineId.set(null);
    this.load();
  }

  constructor() {
    /*
     * The tab is read from `?tab_url=`, which is what `<sa-tabs>` writes when
     * one is picked. Reading it rather than tracking a click is what makes a
     * link to the Pareto open the Pareto — and it keeps the fetch in one place:
     * a tab change and a date change both end at `load()`.
     */
    let first = true;
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((params) => {
        const next = (params.get('tab_url') as ReportTab) ?? 'utilisation';
        const changed = next !== this.tab();
        if (changed) this.tab.set(next);
        if (changed || first) this.load();
        first = false;
      });
  }

  protected load(): void {
    const query = {
      from: this.from(),
      to: this.to(),
      ...(this.machineId() ? { machineId: this.machineId()! } : {}),
      ...(this.productionLineId()
        ? { productionLineId: this.productionLineId()! }
        : {}),
    };

    this.loading.set(true);
    this.error.set(null);

    /*
     * Only the visible tab is fetched. Three aggregations over a month of
     * stoppages on every date change is three times the work for two answers
     * nobody is looking at.
     *
     * Typed as one Observable rather than the union of three: TypeScript will
     * not call `.subscribe` on a union of differently-parameterised signatures,
     * and the three shapes are separated again by the tab check below.
     */
    const request: Observable<unknown> =
      this.tab() === 'utilisation'
        ? this.api.utilisation(query)
        : this.tab() === 'pareto'
          ? this.api.pareto(query)
          : this.api.summary(query);

    request.pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: (result: any) => {
        this.loading.set(false);
        if (this.tab() === 'utilisation') this.utilisation.set(result);
        else if (this.tab() === 'pareto') this.pareto.set(result);
        else this.summary.set(result);
      },
      error: (err: any) => {
        this.loading.set(false);
        this.error.set(err?.message ?? null);
      },
    });
  }

  /**
   * The bar width for a Pareto row, as a percentage string.
   *
   * Relative to the LARGEST row rather than to the total, so the smallest causes
   * are still visible: a bar scaled to the total renders a 2% cause as two
   * pixels, which is indistinguishable from zero and from every other small
   * cause.
   */
  protected barWidth(row: DowntimeParetoRow): string {
    const largest = this.paretoRows()[0]?.minutes ?? 0;
    if (!largest) return '0%';
    return `${Math.max(2, Math.round((row.minutes / largest) * 100))}%`;
  }
}
