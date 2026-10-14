import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LangService, LocalizedPipe } from '@space/core-translate';
import { Alert, Btn, Kpi, Loading, Option, SaControl, Select } from '@space/ui';


import { LocalizedText } from '../../../core/models/erp.models';
import { HrReportsApi } from '../data-access/hr.api';
import { LeaveLiabilityReport } from '../data-access/hr.models';
import { nameOf } from './name-of';
import { Chart } from '../../../shared/chart/chart';
import { ChartData } from '../../../shared/chart/chart.models';

/** One leave type's share of the liability, summed across the workforce. */
interface LiabilityByType {
  code: string;
  name: LocalizedText | null;
  entitledDays: number;
  usedDays: number;
  pendingDays: number;
  remainingDays: number;
}

/**
 * Untaken leave (`/hr/reports/leave-liability`).
 *
 * The number an accountant asks for at year end: unused entitlement is a
 * liability the factory still owes. Read straight from the balances, which are
 * themselves recomputable from the requests — so this can never disagree with
 * the leave module in a way `recalculate` cannot fix.
 *
 * TWO VIEWS OF ONE ANSWER. Per type is the report ("how many days of annual
 * leave do we owe"); per employee is the evidence behind it, and it is here
 * rather than on the overview because it is one row per person per type — 87
 * rows for thirty people, which is a list, not a summary.
 *
 * The year and the department are this report's own filters; the API applies
 * the department inside the query, so it narrows what is SUMMED rather than
 * what is displayed.
 */
@Component({
  selector: 'app-leave-liability-report-page',
  templateUrl: './leave-liability-report-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    RouterLink,
    LocalizedPipe,
    SaControl,
    Select,
    Option,
    Kpi,
    Btn,
    Alert,
    Loading,
    Chart,
  ],
})
export class LeaveLiabilityReportPage {

  protected readonly report = signal<LeaveLiabilityReport | null>(null);
  protected readonly loading = signal(true);
  protected readonly loadFailed = signal(false);

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(HrReportsApi);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly filters = this.fb.group({
    year: this.fb.control<number | string>(new Date().getFullYear()),
    departmentId: this.fb.control<string | null>(null),
  });

  /**
   * Summed per leave type.
   *
   * Grouped here rather than asked for: the endpoint returns one row per
   * employee per type, and what a report wants is the total per kind. Rows whose
   * type has been deleted group under their code, so their days are still
   * counted rather than silently dropped.
   */
  protected readonly byType = computed<LiabilityByType[]>(() => {
    const rows = this.report()?.rows ?? [];
    const byType = new Map<string, LiabilityByType>();

    for (const row of rows) {
      const code = row.leaveTypeCode ?? '—';
      const entry =
        byType.get(code) ??
        ({
          code,
          name: row.leaveType ?? null,
          entitledDays: 0,
          usedDays: 0,
          pendingDays: 0,
          remainingDays: 0,
        } satisfies LiabilityByType);

      entry.entitledDays += row.entitledDays;
      entry.usedDays += row.usedDays;
      entry.pendingDays += row.pendingDays;
      entry.remainingDays += row.remainingDays;
      byType.set(code, entry);
    }

    // Biggest liability first: that is the figure the report is opened for.
    return [...byType.values()].sort((a, b) => b.remainingDays - a.remainingDays);
  });

  /** How many people the figures cover, since the department filter narrows it. */
  protected readonly employees = computed(
    () => new Set((this.report()?.rows ?? []).map((row) => String(row.employeeId ?? ''))).size,
  );

  /**
   * Days owed per leave type.
   *
   * Fed from `byType()`, which already grouped and sorted — so this does NOT
   * re-sort. Re-ordering a series somebody else ranked is how a chart quietly
   * stops agreeing with the table above it.
   */
  protected readonly chart = computed<ChartData | null>(() => {
    const rows = this.byType().filter((row) => row.remainingDays > 0);
    if (!rows.length) return null;

    return {
      categories: rows.map((row) =>
        row.name ? nameOf(row.name, this.lang.lang(), row.code) : row.code,
      ),
      series: [
        {
          name: this.transloco.translate('factory.reports.owed'),
          data: rows.map((row) => row.remainingDays),
        },
      ],
    };
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    const { year, departmentId } = this.filters.getRawValue();
    const parsed = Number(year);

    this.loading.set(true);
    this.api
      .leaveLiability(
        Number.isFinite(parsed) ? Math.trunc(parsed) : new Date().getFullYear(),
        departmentId ?? undefined,
      )
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.report.set(result);
          this.loading.set(false);
          this.loadFailed.set(false);
        },
        error: () => {
          this.loading.set(false);
          this.loadFailed.set(this.report() === null);
        },
      });
  }
}
