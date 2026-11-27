import { DatePipe } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  signal,
  output,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { HasPermDirective } from '@space/core-permissions';
import { LocalizedPipe } from '@space/core-translate';
import { ModalService } from '@space/ui-modal';
import { Alert, Badge, Btn, Loading } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { CountryCode, countryOf } from '../../../core/models/countries';
import { PERM } from '../../../core/permissions/perm-keys';
import { StatusBadge } from '../../../shared/status-badge/status-badge';
import { SubscriptionsApi } from '../../plans/data-access/plans.api';
import {
  daysUntil,
  PLAN_LIMIT_KEYS,
  PlanLimitKey,
  SubscriptionInvoiceRow,
  TenantSubscription,
} from '../../plans/data-access/plans.models';
import { SetPlanModal } from './set-plan-modal';
import { SubscriptionStatusModal } from './subscription-status-modal';

/** One quota row: the cap, or unlimited. */
interface LimitRow {
  key: PlanLimitKey;
  /** `null` means unlimited — never render it as 0. */
  value: number | null;
}

/**
 * One laboratory's subscription, on its detail page.
 *
 * What this screen is for is answering, in order: what is this lab paying for,
 * can it currently write, and what does it owe. Those are three different
 * questions and the panel keeps them visually separate.
 *
 * The distinction it exists to make legible is between the two switches that can
 * stop a lab, because they look alike and are not:
 *
 *  - **`isActive: false`** (the tenant's own suspend switch, above this panel) —
 *    an operator turning the lab off. Blocks login.
 *  - **`isReadOnly: true`** (billing) — the subscription lapsed past its grace
 *    window. Login still works, every list and report still works, and only
 *    writes return `402`.
 *
 * A lapsed lab is never locked out of its own records. It is legally required to
 * retain and produce them, and a result that disappears because an invoice was
 * late is a patient-safety problem rather than a collections tactic. Only
 * `suspended` — set by hand, never by a date — refuses a login.
 */
@Component({
  selector: 'app-tenant-subscription-panel',
  templateUrl: './tenant-subscription-panel.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    TranslocoDirective,
    Btn,
    Badge,
    Alert,
    Loading,
    HasPermDirective,
    LocalizedPipe,
    StatusBadge,
    DatePipe,
  ],
})
export class TenantSubscriptionPanel {
  readonly tenantId = input.required<ObjectId>();
  /** Which country's packages the plan picker offers. */
  readonly country = input<CountryCode | undefined>(undefined);
  /** A package was assigned or replaced here — the page reminds about an offline customer's licence. */
  readonly planSet = output<void>();

  protected readonly PERM = PERM;
  protected readonly countryOf = countryOf;

  private readonly api = inject(SubscriptionsApi);
  private readonly modals = inject(ModalService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly subscription = signal<TenantSubscription | null>(null);
  protected readonly loading = signal(true);
  /**
   * A lab that has never been put on a plan resolves to no subscription rather
   * than to an error, so "not subscribed" is a normal state with its own empty
   * view — not a failure.
   */
  protected readonly loadFailed = signal(false);

  protected readonly plan = computed(() => this.subscription()?.plan ?? null);
  protected readonly record = computed(() => this.subscription()?.subscription ?? null);

  /** Days to the period end. Negative once it has passed. */
  protected readonly daysRemaining = computed(() => daysUntil(this.record()?.endsAt));

  /** Days to the end of grace, when the lab is inside one. */
  protected readonly graceRemaining = computed(() => daysUntil(this.record()?.graceEndsAt));

  /** Writes return 402; reads and printing keep working. */
  protected readonly isReadOnly = computed(() => !!this.subscription()?.isReadOnly);

  /** The one status that refuses a login. */
  protected readonly isSuspended = computed(() => this.subscription()?.status === 'suspended');

  /**
   * The plan's quotas.
   *
   * Reported only — the backend enforces them on a downgrade but does not yet
   * block creating the 26th user on a 25-user plan, so this is a reading, not a
   * guarantee.
   */
  protected readonly limits = computed<LimitRow[]>(() => {
    const source = this.subscription()?.limits ?? {};
    return PLAN_LIMIT_KEYS.map((key) => ({
      key,
      value: typeof source[key] === 'number' ? (source[key] as number) : null,
    }));
  });

  /** Newest first, and only a handful — the full ledger has its own screen. */
  protected readonly invoices = computed<SubscriptionInvoiceRow[]>(() =>
    (this.subscription()?.invoices ?? []).slice(0, 5),
  );

  protected readonly pendingInvoices = computed(
    () => (this.subscription()?.invoices ?? []).filter((i) => i.paymentStatus === 'pending').length,
  );

  constructor() {
    // Re-fetch whenever the page hands over a different lab.
    effect(() => {
      const id = this.tenantId();
      if (id) this.load(id);
    });
  }

  protected reload(): void {
    this.load(this.tenantId());
  }

  private load(tenantId: ObjectId): void {
    this.loading.set(true);
    this.loadFailed.set(false);

    this.api
      .forTenant(tenantId)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (subscription) => {
          this.subscription.set(subscription);
          this.loading.set(false);
        },
        error: () => {
          this.subscription.set(null);
          this.loading.set(false);
          this.loadFailed.set(true);
        },
      });
  }

  /** Assign, upgrade, downgrade or start a trial. Takes effect immediately. */
  protected setPlan(): void {
    const ref = this.modals.open(
      SetPlanModal,
      {
        data: {
          tenantId: this.tenantId(),
          currentPlanCode: this.plan()?.code,
          currentPeriod: this.record()?.period,
          country: this.country(),
        },
      },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (!saved) return;
      this.reload();
      this.planSet.emit();
    });
  }

  /** The manual override — the only route to `suspended`. */
  protected changeStatus(): void {
    const ref = this.modals.open(
      SubscriptionStatusModal,
      { data: { tenantId: this.tenantId(), currentStatus: this.subscription()?.status } },
      'center',
    );
    ref.closed.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => {
      if (saved) this.reload();
    });
  }

  /** A quota reading: the cap, or the word "unlimited" for `null`. */
  protected limitLabel(limit: LimitRow): string {
    return limit.value === null
      ? this.transloco.translate('portal.plans.limits.unlimited')
      : String(limit.value);
  }
}
