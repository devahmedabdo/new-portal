import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink } from '@angular/router';
import { TranslocoDirective } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LangService, LocalizedPipe, localize } from '@space/core-translate';
import { Alert, Badge, Btn, Icon } from '@space/ui';

import { AuthService } from '../../core/auth/auth.service';
import { PERM } from '../../core/permissions/perm-keys';
import { BillingState, Money, Overview, OverviewApi } from './data-access/overview.api';

/** One thing that wants an operator, linking to where it is handled. */
interface AttentionItem {
  key: string;
  icon: string;
  count: number;
  link: string;
  /** Under the label: "1 new today". */
  noteKey?: string;
  noteParams?: Record<string, unknown>;
  tone: 'error' | 'warning' | 'primary';
}

/** A headline figure. */
interface Kpi {
  key: string;
  icon: string;
  value: string;
  /** Several lines for money in several currencies. */
  values?: string[];
  noteKey?: string;
  noteParams?: Record<string, unknown>;
  link?: string;
  accent: string;
}

/** Subscription states in the order they read, each with its colour (written out for Tailwind). */
const STATES: readonly { key: BillingState; bar: string; dot: string }[] = [
  { key: 'active', bar: 'bg-success-500', dot: 'bg-success-500' },
  { key: 'trial', bar: 'bg-primary-500', dot: 'bg-primary-500' },
  { key: 'grace', bar: 'bg-warning-500', dot: 'bg-warning-500' },
  { key: 'expired', bar: 'bg-error-500', dot: 'bg-error-500' },
  { key: 'suspended', bar: 'bg-ink-muted', dot: 'bg-ink-muted' },
];

/**
 * The portal's home (the owner, 2026-12-02: "useless — make it useful, one
 * endpoint, not three"). ONE request, `GET /overview`, carries everything:
 *
 *  - what needs an operator now — open errors, licence alerts, new suggestions
 *    and demo requests, follow-ups due, pages past their year, subscriptions
 *    ending, unpaid invoices — each a link to where it is handled;
 *  - the headline figures — customers, new this month, live subscriptions,
 *    revenue this month against the last, what is unpaid, visits made;
 *  - how much the cloud laboratories use it, by day and by customer;
 *  - the subscriptions ending soonest and the newest customers;
 *  - subscriptions by state and plan, customers by type.
 *
 * Every block arrives only for a role that may open the screen it summarises,
 * and is drawn only when it arrived — never as a zero.
 */
@Component({
  selector: 'app-overview-page',
  templateUrl: './overview-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, RouterLink, DatePipe, LocalizedPipe, Icon, Btn, Badge, Alert, HasPermDirective],
})
export class OverviewPage {
  protected readonly PERM = PERM;
  protected readonly STATES = STATES;

  private readonly api = inject(OverviewApi);
  private readonly auth = inject(AuthService);
  private readonly lang = inject(LangService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly data = signal<Overview | null>(null);
  protected readonly loading = signal(true);
  protected readonly failed = signal(false);

  protected readonly operatorName = computed(() => {
    const user = this.auth.user();
    if (!user) return '';
    return localize(user.name, this.lang.lang()) || user.username;
  });

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failed.set(false);
    this.api
      .overview()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (overview) => {
          this.data.set(overview);
          this.loading.set(false);
        },
        error: () => {
          this.failed.set(true);
          this.loading.set(false);
        },
      });
  }

  // ----- what needs an operator ----------------------------------------------------

  protected readonly attention = computed<AttentionItem[] | null>(() => {
    const data = this.data();
    if (!data) return null;
    const a = data.attention ?? {};
    const items: (AttentionItem | false)[] = [
      a.errors !== undefined && {
        key: 'errors', icon: 'circle-error', count: a.errors.open, link: '/errors', tone: 'error',
        ...(a.errors.newToday ? { noteKey: 'portal.overview.attention.newToday', noteParams: { count: a.errors.newToday } } : {}),
      },
      a.licenceAlerts !== undefined && { key: 'licenceAlerts', icon: 'lock-password', count: a.licenceAlerts, link: '/licence-alerts', tone: 'error' },
      data.subscriptions !== undefined && {
        key: 'endingSoon', icon: 'clock-alert', count: data.subscriptions.endingSoonCount, link: '/tenants', tone: 'warning',
        noteKey: 'portal.overview.attention.withinDays', noteParams: { days: data.subscriptions.endingSoonDays },
      },
      data.subscriptions !== undefined && {
        key: 'unpaid', icon: 'bills', count: data.subscriptions.revenue.pending.reduce((n, m) => n + m.count, 0),
        link: '/subscription-invoices', tone: 'warning',
      },
      a.leads !== undefined && { key: 'leads', icon: 'mail', count: a.leads, link: '/leads', tone: 'primary' },
      a.prospectsDue !== undefined && { key: 'prospectsDue', icon: 'call', count: a.prospectsDue, link: '/prospects', tone: 'primary' },
      a.suggestions !== undefined && { key: 'suggestions', icon: 'lamp', count: a.suggestions, link: '/suggestions', tone: 'primary' },
      a.labSitesDue !== undefined && { key: 'labSitesDue', icon: 'website', count: a.labSitesDue, link: '/lab-sites', tone: 'warning' },
    ];
    return items.filter((item): item is AttentionItem => !!item);
  });

  /** Everything counted, and all of it zero: said as good news. */
  protected readonly allClear = computed(() => {
    const items = this.attention();
    return !!items?.length && items.every((item) => item.count === 0);
  });

  // ----- headline figures -------------------------------------------------------------

  protected readonly kpis = computed<Kpi[]>(() => {
    const data = this.data();
    if (!data) return [];
    const kpis: Kpi[] = [];
    const c = data.customers;
    if (c) {
      kpis.push({
        key: 'customers', icon: 'store', value: this.whole(c.total), link: '/tenants', accent: 'text-success-600 dark:text-success-400',
        noteKey: 'portal.overview.kpi.customersNote', noteParams: { cloud: this.whole(c.cloud.active), offline: this.whole(c.offline) },
      });
      kpis.push({
        key: 'newCustomers', icon: 'user-add', value: this.whole(c.newThisMonth), link: '/tenants', accent: 'text-primary-600 dark:text-primary-400',
        noteKey: 'portal.overview.kpi.lastMonth', noteParams: { value: this.whole(c.newLastMonth) },
      });
    }
    const s = data.subscriptions;
    if (s) {
      kpis.push({
        key: 'liveSubscriptions', icon: 'certificate', value: this.whole(s.byState.active + s.byState.trial), link: '/tenants',
        accent: 'text-success-600 dark:text-success-400',
        noteKey: 'portal.overview.kpi.liveNote', noteParams: { active: s.byState.active, trial: s.byState.trial },
      });
      kpis.push({
        key: 'revenue', icon: 'money-in', value: this.moneyLines(s.revenue.thisMonth)[0], values: this.moneyLines(s.revenue.thisMonth),
        link: '/subscription-invoices', accent: 'text-success-600 dark:text-success-400',
        noteKey: 'portal.overview.kpi.lastMonth', noteParams: { value: this.moneyLines(s.revenue.lastMonth).join(' · ') },
      });
      kpis.push({
        key: 'unpaid', icon: 'bills', value: this.moneyLines(s.revenue.pending)[0], values: this.moneyLines(s.revenue.pending),
        link: '/subscription-invoices', accent: 'text-warning-600 dark:text-warning-400',
        noteKey: 'portal.overview.kpi.invoices', noteParams: { count: s.revenue.pending.reduce((n, m) => n + m.count, 0) },
      });
    }
    const u = data.usage;
    if (u) {
      kpis.push({
        key: 'visits', icon: 'flask', value: this.whole(u.total), accent: 'text-primary-600 dark:text-primary-400',
        noteKey: 'portal.overview.kpi.today', noteParams: { value: this.whole(u.today) },
      });
    }
    return kpis;
  });

  // ----- charts, drawn with plain bars ----------------------------------------------------

  /** The visits per day as bar heights (0–100), with the day for the tooltip. */
  protected readonly visitBars = computed(() => {
    const usage = this.data()?.usage;
    if (!usage) return [];
    const max = Math.max(1, ...usage.visits);
    return usage.days.map((day, index) => ({ day, count: usage.visits[index], height: (usage.visits[index] * 100) / max }));
  });

  /** Paid revenue per month, one row of bars per currency. */
  protected readonly revenueBars = computed(() => {
    const revenue = this.data()?.subscriptions?.revenue;
    if (!revenue) return [];
    return revenue.series.map((series) => {
      const max = Math.max(1, ...series.values);
      return {
        currency: series.currency,
        bars: revenue.months.map((month, index) => ({
          month,
          label: this.monthLabel(month),
          amount: this.money(series.values[index], series.currency),
          height: (series.values[index] * 100) / max,
        })),
      };
    });
  });

  /** Subscriptions by state as one bar of segments. */
  protected readonly stateBar = computed(() => {
    const states = this.data()?.subscriptions?.byState;
    if (!states) return null;
    const total = STATES.reduce((n, state) => n + (states[state.key] ?? 0), 0);
    return {
      total,
      segments: STATES.map((state) => ({ ...state, count: states[state.key] ?? 0, share: total ? ((states[state.key] ?? 0) * 100) / total : 0 })),
    };
  });

  /** Customers by type, each with its share of the largest. */
  protected readonly typeBars = computed(() => {
    const types = this.data()?.customers?.byType ?? [];
    const max = Math.max(1, ...types.map((row) => row.count));
    return types.map((row) => ({ ...row, width: (row.count * 100) / max }));
  });

  // ----- formatting ---------------------------------------------------------------------

  /** Latin digits in either language, as every figure in these apps is printed. */
  private whole(value: number): string {
    return new Intl.NumberFormat(`${this.lang.lang()}-u-nu-latn`).format(value);
  }

  protected money(amount: number, currency: string): string {
    try {
      return new Intl.NumberFormat(`${this.lang.lang()}-u-nu-latn`, { style: 'currency', currency, maximumFractionDigits: 0 }).format(amount);
    } catch {
      return `${this.whole(Math.round(amount))} ${currency}`;
    }
  }

  /** One line per currency; nothing is "0" in the first currency, never blank. */
  private moneyLines(totals: readonly Money[]): string[] {
    return totals.length ? totals.map((total) => this.money(total.amount, total.currency)) : [this.whole(0)];
  }

  private monthLabel(month: string): string {
    const [year, index] = month.split('-').map(Number);
    return new Intl.DateTimeFormat(`${this.lang.lang()}-u-nu-latn`, { month: 'short' }).format(new Date(year, index - 1, 1));
  }

  /** "in 3 days", "today", "ended 2 days ago". */
  protected daysKey(daysLeft: number): { key: string; params: Record<string, unknown> } {
    if (daysLeft > 0) return { key: 'portal.overview.ending.inDays', params: { count: daysLeft } };
    if (daysLeft === 0) return { key: 'portal.overview.ending.today', params: {} };
    return { key: 'portal.overview.ending.ago', params: { count: -daysLeft } };
  }
}
