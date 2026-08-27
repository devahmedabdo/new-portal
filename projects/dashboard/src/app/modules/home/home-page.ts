import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { Paginated } from '@space-core-http';
import { HasPermDirective, PermissionsService } from '@space-core-permissions';
import { LangService, localize, LocalizedPipe } from '@space-core-translate';
import { Btn, Icon } from '@space-ui/ui';
import { Observable, forkJoin, of } from 'rxjs';
import { catchError, map } from 'rxjs/operators';

import { AuthService } from '../../core/auth/auth.service';
import { PERM, PermKey } from '../../core/permissions/perm-keys';
import { SystemInitService } from '../../core/system/system-init.service';
import { StatusBadge } from '../../shared/status-badge/status-badge';
import { InvoicesApi } from '../accounting/data-access/accounting.api';
import { ResultsApi } from '../results/data-access/results.api';
import { alertParameter, alertPatient } from '../results/data-access/results.models';
import { VisitsApi } from '../visits/data-access/visits.api';
import { VisitRow, visitPatient } from '../visits/data-access/visits.models';

/** One headline number. `value === null` renders as a dash, never as a zero. */
interface Kpi {
  key: string;
  labelKey: string;
  icon: string;
  value: number | null;
  link: string;
  /** Pre-applies the same filter the number counts, so the tile lands on it. */
  queryParams?: Record<string, string>;
  tone?: 'neutral' | 'warning' | 'error';
}

/** How many recent visits the panel shows. */
const RECENT_LIMIT = 8;

/**
 * The lab's landing screen (`/`).
 *
 * The LIS exposes no aggregate endpoint, so every number here is the
 * `pagination.total` of the very list the tile links to — a tile can therefore
 * never disagree with the screen it opens. Money figures are deliberately
 * absent: `GET /daily-closing/summary` returns the CLOSING RECORD for a date,
 * not a running total, so there is no honest "revenue today" to show before the
 * day is closed.
 *
 * Every request is permission-gated and fails soft: a role without
 * `invoices:view` simply has no invoice tile, and a call that errors leaves its
 * tile blank rather than taking the page down.
 */
@Component({
  selector: 'app-home-page',
  templateUrl: './home-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    RouterLink,
    Icon,
    Btn,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
})
export class HomePage {
  protected readonly PERM = PERM;
  protected readonly visitPatient = visitPatient;
  protected readonly alertPatient = alertPatient;
  protected readonly alertParameter = alertParameter;

  /** Any one of these makes the quick-actions panel worth showing. */
  protected readonly quickActionPerms: readonly PermKey[] = [
    PERM.visitsCreate,
    PERM.patientsCreate,
    PERM.resultsUpdate,
  ];

  private readonly visitsApi = inject(VisitsApi);
  private readonly resultsApi = inject(ResultsApi);
  private readonly invoicesApi = inject(InvoicesApi);
  private readonly system = inject(SystemInitService);
  private readonly permissions = inject(PermissionsService);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly loading = signal(true);
  protected readonly recentVisits = signal<VisitRow[]>([]);

  /** Fetched totals, keyed by tile. A missing key means "not allowed / failed". */
  private readonly totals = signal<Record<string, number | null>>({});

  /** Alerts come from the badge the shell already keeps — no extra request. */
  protected readonly pendingAlerts = computed(() => this.system.pendingAlerts().slice(0, 5));

  protected readonly userName = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    return localize(user.name, this.lang.lang()) || user.username;
  });

  protected readonly labName = computed(() => {
    const tenant = this.auth.tenantInfo();
    return tenant ? localize(tenant.name, this.lang.lang()) || tenant.code : '';
  });

  protected readonly kpis = computed<Kpi[]>(() => {
    const totals = this.totals();
    const tiles: Kpi[] = [];
    const has = (perm: PermKey) => this.permissions.has(perm);

    if (has(PERM.visitsView)) {
      tiles.push({
        key: 'today',
        labelKey: 'lis.home.visitsToday',
        icon: 'clock',
        value: totals['today'] ?? null,
        link: '/visits',
      });
      tiles.push({
        key: 'pending',
        labelKey: 'lis.home.awaitingCollection',
        icon: 'biometric-device',
        value: totals['pending'] ?? null,
        link: '/visits',
        queryParams: { status: 'pending' },
        tone: 'warning',
      });
      tiles.push({
        key: 'inProgress',
        labelKey: 'lis.home.inProgress',
        icon: 'in-progress',
        value: totals['inProgress'] ?? null,
        link: '/visits',
        queryParams: { status: 'in_progress' },
      });
    }

    if (has(PERM.resultsView)) {
      tiles.push({
        key: 'verification',
        labelKey: 'lis.home.awaitingVerification',
        icon: 'double-check',
        value: totals['verification'] ?? null,
        link: '/results/verification',
        tone: 'warning',
      });
    }

    if (has(PERM.criticalAlertsView)) {
      tiles.push({
        key: 'alerts',
        labelKey: 'lis.home.openAlerts',
        icon: 'circle-error',
        // Reactive: acknowledging an alert updates the shell badge and this tile.
        value: this.system.pendingAlertsCount(),
        link: '/critical-alerts',
        tone: 'error',
      });
    }

    if (has(PERM.invoicesView)) {
      tiles.push({
        key: 'unpaid',
        labelKey: 'lis.home.unpaidInvoices',
        icon: 'bills',
        value: totals['unpaid'] ?? null,
        link: '/invoices',
      });
    }

    return tiles;
  });

  constructor() {
    this.load();
  }

  protected refresh(): void {
    this.system.refreshAlerts();
    this.load();
  }

  private load(): void {
    this.loading.set(true);

    const total = (page: Paginated<unknown>): number =>
      page.pagination?.mode === 'full' ? page.pagination.total : page.items.length;

    /** A count the caller is allowed to see, or null. Never throws. */
    const count = (
      perm: PermKey,
      source: () => Observable<Paginated<unknown>>,
    ): Observable<number | null> =>
      this.permissions.has(perm)
        ? source().pipe(
            map(total),
            catchError(() => of(null)),
          )
        : of(null);

    forkJoin({
      today: count(PERM.visitsView, () =>
        // Local midnight, sent as an instant — the backend casts it to a Date.
        this.visitsApi.list({ columns: { createdAt: { op: 'gte', value: startOfToday() } } }),
      ),
      pending: count(PERM.visitsView, () =>
        this.visitsApi.list({ columns: { status: 'pending' } }),
      ),
      inProgress: count(PERM.visitsView, () =>
        this.visitsApi.list({ columns: { status: 'in_progress' } }),
      ),
      verification: count(PERM.resultsView, () =>
        // `resulted` is entered-but-unverified: exactly the sign-off queue.
        this.resultsApi.list({ columns: { status: 'resulted' } }),
      ),
      unpaid: count(PERM.invoicesView, () =>
        this.invoicesApi.list({ columns: { status: ['issued', 'partially_paid'] } }),
      ),
    })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((totals) => {
        this.totals.set(totals);
        this.loading.set(false);
      });

    if (this.permissions.has(PERM.visitsView)) {
      this.visitsApi
        .list({ limit: RECENT_LIMIT })
        .pipe(
          // Already newest-first (the visits repository sorts by createdAt desc),
          // so the head of the page is the recent activity.
          map((page) => page.items.slice(0, RECENT_LIMIT)),
          catchError(() => of([] as VisitRow[])),
          takeUntilDestroyed(this.destroyRef),
        )
        .subscribe((visits) => this.recentVisits.set(visits));
    }
  }
}

/** Local midnight as an ISO instant, for `createdAt[gte]`. */
function startOfToday(): string {
  const date = new Date();
  date.setHours(0, 0, 0, 0);
  return date.toISOString();
}
