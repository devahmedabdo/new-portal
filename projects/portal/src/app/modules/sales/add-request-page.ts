import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space-core-http';
import { LocalizedPipe } from '@space-core-translate';
import { applyServerErrors } from '@space-ui/form';
import {
  Alert,
  Btn,
  Card,
  Datepicker,
  Option,
  SaControl,
  Select,
  Selection,
  ToastService,
  Uploader,
} from '@space-ui/ui';

import { Id } from '../../core/models/hd.models';
import { SalesApi } from './data-access/sales.api';
import {
  PlanFeature,
  SalesRequestLimit,
  SalesRequestPayload,
  SellablePlan,
} from './data-access/sales.models';

/**
 * Raise a signup request (`/sales/new`).
 *
 * A full page rather than a modal: it is three sections long, the plan section
 * grows a row per add-on, and a salesperson often fills it while on the phone.
 *
 * Add-on counts are held outside the reactive form. They are keyed by feature
 * id and only exist once a plan is chosen, so a `FormArray` would have to be
 * torn down and rebuilt on every plan change for no gain.
 */
@Component({
  selector: 'app-add-request-page',
  templateUrl: './add-request-page.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    Card,
    SaControl,
    Select,
    Option,
    Datepicker,
    Btn,
    Alert,
    Uploader,
    Selection,
  ],
})
export class AddRequestPage {
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(SalesApi);
  private readonly router = inject(Router);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Filled by the plan select's `get_value` output — see the template. */
  protected readonly plans = signal<SellablePlan[]>([]);
  protected readonly saving = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  /** `{ featureId: count }` — see the class note on why this is not a FormArray. */
  protected readonly counts = signal<Record<string, number>>({});

  protected readonly form = this.fb.group({
    // Nested to match the API, which validates these three as `client.*`. A
    // flat group would put every 422 message on the form instead of on the
    // field that caused it, because the paths would not line up.
    client: this.fb.group({
      name: this.fb.control('', Validators.required),
      email: this.fb.control('', [Validators.required, Validators.email]),
      phone: this.fb.control('', Validators.required),
    }),
    trade_name: this.fb.control('', Validators.required),
    city: this.fb.control('', Validators.required),
    tax_number: this.fb.control(''),
    activity_id: this.fb.control<Id | null>(null, Validators.required),
    referral_code: this.fb.control(''),
    note: this.fb.control(''),
    plan_id: this.fb.control<Id | null>(null, Validators.required),
    // Default one year out, which is what the legacy form opened with.
    expire_date: this.fb.control(oneYearOut()),
    receipt: this.fb.control<File | null>(null),
    /** Required by the API: whether the money has already been collected. */
    is_paid: this.fb.control(false),
    send_lang: this.fb.control<'ar' | 'en'>('ar'),
  });

  private readonly planId = signal<Id | null>(null);

  protected readonly selectedPlan = computed(() =>
    this.plans().find((p) => p.id === this.planId()) ?? null,
  );

  protected readonly features = computed<PlanFeature[]>(
    () => this.selectedPlan()?.features ?? [],
  );

  /**
   * Base price plus every add-on above it. A count over the plan's own
   * `counter` cap is excluded rather than silently charged — the legacy form
   * did the same, and the server would reject it anyway.
   */
  protected readonly total = computed(() => {
    const base = Number(this.selectedPlan()?.price ?? 0);
    const counts = this.counts();

    const extras = this.features().reduce((sum, feature) => {
      const picked = Number(counts[feature.id] ?? 0);
      const cap = feature.counter;
      if (cap !== null && picked > cap) return sum;
      return sum + picked * Number(feature.extra_price ?? 0);
    }, 0);

    return base + extras;
  });

  constructor() {
    // Changing the plan invalidates every add-on count — the next plan's
    // features are a different set entirely.
    this.form
      .get('plan_id')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => {
        this.planId.set(id as Id | null);
        this.counts.set({});
      });
  }

  protected countOf(feature: PlanFeature): number {
    return this.counts()[feature.id] ?? 0;
  }

  protected setCount(feature: PlanFeature, raw: unknown): void {
    const cap = feature.counter;
    const parsed = Math.max(0, Math.floor(Number(raw) || 0));
    const value = cap === null ? parsed : Math.min(parsed, cap);
    this.counts.update((current) => ({ ...current, [feature.id]: value }));
  }

  /** `null` on a feature's cap means unlimited, which the table shows as ∞. */
  protected capOf(feature: PlanFeature): string {
    return feature.counter === null ? '∞' : String(feature.counter);
  }

  protected submit(): void {
    if (this.saving()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    const payload: SalesRequestPayload = {
      client: { name: v.client.name, email: v.client.email, phone: v.client.phone },
      trade_name: v.trade_name,
      city: v.city,
      tax_number: v.tax_number || null,
      activity_id: v.activity_id,
      referral_code: v.referral_code || null,
      note: v.note || null,
      plan_id: v.plan_id,
      expire_date: v.expire_date || null,
      send_lang: v.send_lang,
      total: this.total(),
      is_paid: v.is_paid,
      limits: this.limits(),
      receipt: v.receipt,
    };

    this.saving.set(true);
    this.errorMessage.set(null);

    this.api
      .create(payload)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: () => {
          this.saving.set(false);
          this.toaster.show({
            message: this.transloco.translate('hd.sales.created'),
            icon: 'circle-check',
            type: 'success',
          });
          void this.router.navigate(['/sales']);
        },
        error: (error: unknown) => {
          this.saving.set(false);

          if (error instanceof ApiValidationError) {
            // Each message lands on the control the server named. Anything it
            // names that this form has no field for ends up on the group, and
            // is shown in the alert rather than swallowed.
            applyServerErrors(this.form, error);
            const formLevel = this.form.errors?.['server'];
            this.errorMessage.set(typeof formLevel === 'string' ? formLevel : null);
            return;
          }

          if (error instanceof ApiError) this.errorMessage.set(error.message);
        },
      });
  }

  protected cancel(): void {
    void this.router.navigate(['/sales']);
  }

  /**
   * Every feature on the chosen plan, keyed by its `module`.
   *
   * The server reads this as the complete add-on state for the subscription,
   * so untouched features go out at zero rather than being left out — the same
   * contract `customer-success/upgrade` has for a renewal.
   *
   * `module` is the key because that is what the API addresses a feature by;
   * the id rides along inside the entry. A feature without one falls back to
   * its id so the line is still sent rather than silently dropped.
   */
  private limits(): Record<string, SalesRequestLimit> {
    const limits: Record<string, SalesRequestLimit> = {};

    for (const feature of this.features()) {
      const cap = feature.counter;
      const count = this.countOf(feature);

      limits[feature.module ?? String(feature.id)] = {
        id: feature.id,
        // A count over the plan's ceiling is not billed — same rule `total`
        // applies, so the figure on screen is the figure that gets charged.
        count: cap === null || count <= cap ? count : 0,
        amount: Number(feature.extra_price ?? 0),
      };
    }

    return limits;
  }
}

function oneYearOut(): string {
  const date = new Date();
  date.setFullYear(date.getFullYear() + 1);
  return date.toISOString().slice(0, 10);
}
