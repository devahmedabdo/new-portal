import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Alert, Btn } from '@space/ui';
import { startWith, switchMap, catchError, of, tap } from 'rxjs';

import { ChoiceChips } from '../../../shared/choice-chips/choice-chips';
import { ProspectsApi } from '../data-access/prospects.api';
import { countryName, percent, ProspectBreakdown, ProspectBreakdownRow, ProspectStats } from '../data-access/prospects.models';
import { ANALYSIS_PERIODS, AnalysisPeriod, dailyBars, funnelSteps, insights, periodRange, replyTime } from './prospect-analysis';

/** The breakdowns, in the order the page shows them, and where their keys' words live. */
const BREAKDOWNS: { field: ProspectBreakdown; words: string | null }[] = [
  { field: 'group', words: null },
  { field: 'pitch', words: null },
  { field: 'friendship', words: 'friendships' },
  { field: 'country', words: 'country' },
  { field: 'role', words: 'roles' },
  { field: 'currentSystem', words: 'systems' },
  { field: 'channel', words: 'channels' },
  { field: 'edition', words: 'editions' },
];

/**
 * Sales analysis (`/prospects/analysis`) — of the prospects ADDED in a period,
 * how far they got and why the rest said no: the figures, the way from a
 * message to a subscription, the reasons, the days' work, and the same split by
 * group, message, Facebook friendship, country, who they are, what they run on, channel and edition.
 * A few sentences on top say what the numbers mean — never from fewer than five
 * messages. `GET /prospects/stats` (FRONTEND.md in `apps/admin/src/modules/prospects`).
 */
@Component({
  selector: 'app-prospect-analysis-page',
  templateUrl: './prospect-analysis-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, LocalizedPipe, RouterLink, ChoiceChips, Btn, Alert],
})
export class ProspectAnalysisPage {
  private readonly api = inject(ProspectsApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly periods = ANALYSIS_PERIODS;
  protected readonly breakdowns = BREAKDOWNS;
  protected readonly percent = percent;
  protected readonly countryName = countryName;

  protected readonly period = new FormControl<AnalysisPeriod>('30d', { nonNullable: true });
  protected readonly stats = signal<ProspectStats | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);
  private readonly range = signal(periodRange('30d'));

  protected readonly funnel = computed(() => (this.stats() ? funnelSteps(this.stats()!) : []));
  protected readonly insights = computed(() => (this.stats() ? insights(this.stats()!) : []));
  protected readonly replyTime = computed(() => replyTime(this.stats()?.medianReplyHours ?? null));
  protected readonly days = computed(() => (this.stats() ? dailyBars(this.stats()!, this.range()) : []));
  protected readonly dayMax = computed(() => Math.max(1, ...this.days().map((d) => d.added)));
  protected readonly reasonMax = computed(() => Math.max(1, ...(this.stats()?.lostReasons ?? []).map((r) => r.count)));

  constructor() {
    this.period.valueChanges
      .pipe(
        startWith(this.period.value),
        tap((period) => {
          this.range.set(periodRange(period));
          this.loading.set(true);
          this.failed.set(false);
        }),
        switchMap(() =>
          this.api.stats(this.range()).pipe(
            catchError(() => {
              this.failed.set(true);
              return of(null);
            }),
          ),
        ),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((stats) => {
        this.loading.set(false);
        if (stats) this.stats.set(stats);
      });
  }

  protected retry(): void {
    this.period.setValue(this.period.value);
  }

  protected rows(field: ProspectBreakdown): ProspectBreakdownRow[] {
    return this.stats()?.breakdowns[field] ?? [];
  }

  /** A bar's length: share of the biggest, so the longest bar fills its track. */
  protected width(value: number, max: number): number {
    return max > 0 ? Math.round((value * 100) / max) : 0;
  }
}
