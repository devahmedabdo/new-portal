import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, Icon, Loading, SaControl, TooltipDirective } from '@space/ui';

import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { ResultEntryItem, ResultEntryModal } from '@lab-shared/results';
import { provideLabResultEntry } from '../../results/data-access/lab-result-entry';
import { MicrobiologyApi } from '../data-access/microbiology.api';
import { CultureClock, CultureDue, CultureRow, cultureClock } from '../data-access/microbiology.models';
import { CultureReadingModal, CultureReadingModalData } from './culture-reading-modal';

type Filter = 'all' | 'overdue' | 'due_today' | 'not_started';

interface Card {
  row: CultureRow;
  clock: CultureClock;
  /** One cell per day of the culture: done, today, or to come — the progress strip. */
  strip: ('done' | 'today' | 'ahead')[];
}

/** Late first, then due today, then the rest — each oldest first. */
const URGENCY: Record<CultureDue, number> = { overdue: 0, due_today: 1, on_track: 2 };

/**
 * Cultures on the bench (`/cultures`) — every culture drawn and not yet
 * entered, with where it is in its days.
 *
 * A culture is read over days: plated, read the next morning, its sensitivity
 * read the day after. Each card says which day it is on and when it is due —
 * from its analysis's turnaround — with the late ones first, its latest reading,
 * and the three things done to it: add today's reading, print a PRELIMINARY
 * report, enter the final result. Entering the result takes it off this list
 * and into the verification queue.
 */
@Component({
  selector: 'app-cultures-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [FormsModule, TranslocoDirective, HasPermDirective, StatusBadge, LocalizedPipe, DatePipe, Alert, Badge, Btn, Icon, Loading, SaControl, TooltipDirective],
  template: `
    <ng-container *transloco="let t">
      <div class="mb-4 flex flex-wrap items-center justify-between gap-3">
        <p class="max-w-2xl text-sm text-ink-secondary">{{ t('lis.cultures.hint') }}</p>
        <sa-btn icon="reload" [loading]="loading()" [saTooltip]="t('table.refresh')" (clicked)="load()" data-cultures-refresh></sa-btn>
      </div>

      <div class="mb-4 flex flex-wrap items-center gap-2">
        <div class="no-scrollbar flex max-w-full gap-0.5 overflow-x-auto rounded-xl border border-edge bg-panel p-1" role="group" data-cultures-filters>
          @for (option of FILTERS; track option) {
            <button type="button" class="whitespace-nowrap rounded-lg px-3 py-1.5 text-sm duration-200"
              [class.bg-success-500]="filter() === option" [class.text-white]="filter() === option"
              [class.text-ink-secondary]="filter() !== option" (click)="filter.set(option)" [attr.data-cultures-filter]="option">
              {{ t('lis.cultures.filter.' + option) }} <span class="opacity-75">({{ counts()[option] }})</span>
            </button>
          }
        </div>
        <sa-control class="min-w-56 grow sm:max-w-xs" icon="search" [ngModel]="search()" (ngModelChange)="search.set($event ?? '')"
          [ngModelOptions]="{ standalone: true }" [placeholder]="t('lis.cultures.search')" data-cultures-search></sa-control>
      </div>

      @if (error(); as message) {
        <sa-alert color="error" class="mb-4 block">{{ message }}</sa-alert>
      }

      @if (loading() && !cards().length) {
        <sa-loading></sa-loading>
      } @else {
        <ul class="grid gap-3" [class.opacity-60]="loading()" data-cultures-list>
          @for (card of shown(); track card.row._id) {
            <li class="rounded-2xl border bg-panel p-4"
              [class.border-error-400]="card.clock.state === 'overdue'"
              [class.border-warning-400]="card.clock.state === 'due_today'"
              [class.border-edge]="card.clock.state === 'on_track'"
              [attr.data-culture-card]="card.clock.state">
              <div class="flex flex-wrap items-start justify-between gap-3">
                <!-- Who, and which culture. -->
                <div class="min-w-0">
                  <p class="flex flex-wrap items-center gap-2">
                    <span class="font-medium text-ink">{{ card.row.visit.patient?.name }}</span>
                    @if (card.row.visit.priority && card.row.visit.priority !== 'normal') {
                      <app-status-badge kind="priority" [value]="card.row.visit.priority"></app-status-badge>
                    }
                  </p>
                  <p class="mt-0.5 text-sm text-ink-secondary">
                    {{ card.row.test.name | localized }}
                    <span class="font-mono text-xs">· {{ card.row.visit.code }}</span>
                  </p>
                </div>

                <!-- Where it is in its days. -->
                <div class="min-w-48" data-culture-days>
                  <div class="mb-1 flex items-center justify-between gap-2 text-xs">
                    <span class="font-medium text-ink">
                      @if (card.clock.start) {
                        {{ t('lis.cultures.dayOf', { day: card.clock.day, days: card.clock.days }) }}
                      } @else {
                        {{ t('lis.cultures.notStarted') }}
                      }
                    </span>
                    <sa-badge [color]="card.clock.state === 'overdue' ? 'error' : card.clock.state === 'due_today' ? 'warning' : 'neutral'"
                      [attr.data-culture-due]="card.clock.state">
                      {{ t('lis.cultures.state.' + card.clock.state) }}
                    </sa-badge>
                  </div>
                  <div class="flex gap-1" aria-hidden="true">
                    @for (cell of card.strip; track $index) {
                      <span class="h-1.5 grow rounded-full"
                        [class.bg-success-500]="cell === 'done'"
                        [class.bg-warning-500]="cell === 'today'"
                        [class.bg-panel-secondary]="cell === 'ahead'"></span>
                    }
                  </div>
                  @if (card.clock.due) {
                    <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.cultures.due') }}: {{ card.clock.due | date: 'EEE d MMM, HH:mm' }}</p>
                  }
                </div>
              </div>

              <!-- Its latest reading. -->
              <div class="mt-3 flex flex-wrap items-center justify-between gap-3 border-t border-edge pt-3">
                <p class="min-w-0 text-sm" data-culture-last>
                  @if (card.clock.last; as last) {
                    <span class="font-medium text-ink">{{ t('lis.cultures.stage.' + last.stage) }}</span>
                    @if (last.count) { <span class="text-ink-secondary" dir="ltr">· {{ last.count }}</span> }
                    @if (last.note) { <span class="text-ink-secondary">· {{ last.note }}</span> }
                    <span class="text-xs text-ink-muted"> · {{ last.at | date: 'd MMM, HH:mm' }}</span>
                  } @else {
                    <span class="text-ink-secondary">{{ t('lis.cultures.noReading') }}</span>
                  }
                </p>
                <div class="flex flex-wrap gap-2">
                  @if (card.row.cultureLog.length) {
                    <sa-btn *appHasPerm="PERM.labReportsView" icon="print" (clicked)="preliminary(card.row)" data-culture-preliminary>
                      {{ t('lis.cultures.preliminary') }}
                    </sa-btn>
                  }
                  <sa-btn *appHasPerm="PERM.resultsCreate" icon="edit" (clicked)="enterResult(card.row)" data-culture-result>
                    {{ t('lis.cultures.final') }}
                  </sa-btn>
                  <sa-btn *appHasPerm="PERM.resultsCreate" icon="plus" variant="primary" color="success" (clicked)="read(card.row)" data-culture-read>
                    {{ t('lis.cultures.read') }}
                  </sa-btn>
                </div>
              </div>
            </li>
          } @empty {
            <li class="rounded-2xl border border-dashed border-edge p-10 text-center" data-cultures-empty>
              <sa-icon icon="flask" [size]="36" class="mx-auto mb-2 text-ink-secondary"></sa-icon>
              <p class="text-sm text-ink-secondary">{{ t(cards().length ? 'lis.cultures.noneMatch' : 'lis.cultures.none') }}</p>
            </li>
          }
        </ul>
      }
    </ng-container>
  `,
})
export class CulturesPage {
  private readonly api = inject(MicrobiologyApi);
  private readonly modals = inject(ModalService);
  private readonly router = inject(Router);
  private readonly lang = inject(LangService);
  private readonly transloco = inject(TranslocoService);

  protected readonly PERM = PERM;
  protected readonly FILTERS: readonly Filter[] = ['all', 'overdue', 'due_today', 'not_started'];

  private readonly rows = signal<CultureRow[]>([]);
  protected readonly loading = signal(true);
  protected readonly error = signal<string | null>(null);
  protected readonly filter = signal<Filter>('all');
  protected readonly search = signal('');
  /** Re-read every minute: a culture becomes due while the page is open. */
  private readonly now = signal(new Date());

  protected readonly cards = computed<Card[]>(() => {
    const now = this.now();
    return this.rows()
      .map((row) => {
        const clock = cultureClock(row, now);
        const strip = Array.from({ length: clock.days }, (_, i) =>
          !clock.start ? 'ahead' : i < clock.day ? 'done' : i === clock.day ? 'today' : 'ahead',
        ) as Card['strip'];
        return { row, clock, strip };
      })
      .sort(
        (a, b) =>
          URGENCY[a.clock.state] - URGENCY[b.clock.state] ||
          (a.clock.start?.getTime() ?? 0) - (b.clock.start?.getTime() ?? 0),
      );
  });

  protected readonly counts = computed<Record<Filter, number>>(() => {
    const cards = this.cards();
    return {
      all: cards.length,
      overdue: cards.filter((card) => card.clock.state === 'overdue').length,
      due_today: cards.filter((card) => card.clock.state === 'due_today').length,
      not_started: cards.filter((card) => !card.row.cultureLog.length).length,
    };
  });

  protected readonly shown = computed(() => {
    const filter = this.filter();
    const typed = this.search().trim().toLocaleLowerCase();
    return this.cards().filter((card) => {
      if (filter === 'overdue' && card.clock.state !== 'overdue') return false;
      if (filter === 'due_today' && card.clock.state !== 'due_today') return false;
      if (filter === 'not_started' && card.row.cultureLog.length) return false;
      if (!typed) return true;
      const name = localize(card.row.test.name as never, this.lang.lang() as 'ar' | 'en') ?? '';
      return [card.row.visit.patient?.name, card.row.visit.patient?.code, card.row.visit.code, name]
        .some((value) => (value ?? '').toLocaleLowerCase().includes(typed));
    });
  });

  constructor() {
    this.load();
    const timer = setInterval(() => this.now.set(new Date()), 60_000);
    // A destroyed page stops ticking.
    inject(DestroyRef).onDestroy(() => clearInterval(timer));
  }

  load(): void {
    this.loading.set(true);
    this.error.set(null);
    this.api.cultures().subscribe({
      next: (rows) => {
        this.rows.set(rows ?? []);
        this.now.set(new Date());
        this.loading.set(false);
      },
      error: (error: unknown) => {
        this.loading.set(false);
        this.error.set(error instanceof ApiError ? error.message : this.transloco.translate('common.loadError'));
      },
    });
  }

  /** Today's reading; the card takes the culture as the server now has it. */
  protected read(row: CultureRow): void {
    const data: CultureReadingModalData = { culture: row };
    this.modals
      .open(CultureReadingModal, { data }, 'top')
      .closed.subscribe((updated) => {
        if (!updated) return;
        this.rows.update((rows) => rows.map((each) => (each._id === row._id ? (updated as CultureRow) : each)));
      });
  }

  /** The final result: the culture form, started from the growth noted on the bench. */
  protected enterResult(row: CultureRow): void {
    // What the form reads off an item, and nothing it does not: a culture has no result yet.
    const item: ResultEntryItem = {
      _id: row._id,
      visit: row.visit._id,
      test: row.test,
      status: row.status,
      result: null,
      cultureLog: row.cultureLog,
    };
    this.modals
      .open(ResultEntryModal, { data: { item }, providers: [provideLabResultEntry()] }, 'top')
      .closed.subscribe((saved) => {
        if (saved) this.load();
      });
  }

  /** Its preliminary report — the visit's report page, for this culture alone. */
  protected preliminary(row: CultureRow): void {
    void this.router.navigate(['/reports/visits', row.visit._id], { queryParams: { preliminary: row._id } });
  }
}
