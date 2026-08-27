import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  output,
  OnInit,
  untracked,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { LocalizedPipe } from '@space-core-translate';
import {
  Datepicker,
  Loading,
  Option,
  SaControl,
  Select,
  ToastService,
  Uploader,
} from '@space-ui/ui';
import { of } from 'rxjs';
import { catchError } from 'rxjs/operators';

import { Id, Uuid } from '../../../core/models/hd.models';
import { PlanFeature, SellablePlan } from '../../sales/data-access/sales.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import {
  CS_RENEW_PERIOD,
  CS_RENEW_PERIODS,
  CsLogEntry,
  CsRenewLimit,
  CsRenewPeriod,
  CsSubscription,
} from '../data-access/customer-success.models';

/** How far out a grace extension runs by default. */
const GRACE_DAYS = 3;

/**
 * Renew or upgrade a client's subscription.
 *
 * The form starts from what the client is on today: the current plan is
 * preselected and each add-on is seeded with the count they already have, so
 * a straight renewal is one click and an upgrade is a diff rather than a
 * re-entry.
 *
 * The receipt is a real file. It reaches our own API as multipart instead of
 * being PUT to a CDN from the browser, which is what the legacy did with a
 * storage key compiled into the bundle.
 */
@Component({
  selector: 'app-renew-form',
  templateUrl: './renew-form.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    LocalizedPipe,
    Loading,
    SaControl,
    Select,
    Option,
    Datepicker,
    Uploader,
  ],
})
export class RenewForm implements OnInit {
  readonly registerId = input.required<Id>();
  readonly registerUuid = input.required<Uuid>();
  /** Current expiry, which the no-gap option renews from. */
  readonly expireAt = input<string | null>(null);
  /**
   * Open pre-filled for a short grace extension rather than a full renewal —
   * a custom window ending a few days out, which is what the header shortcut
   * on a just-lapsed client asks for.
   */
  readonly grace = input<boolean>(false);
  /**
   * The plan the client record says they are on.
   *
   * A fallback for preselecting the plan, used when the subscription read
   * returns nothing — which is what a lapsed client produces, and a lapsed
   * client is precisely who the grace shortcut is opened for. Without it the
   * form opens with no plan chosen on the one path where the plan was never
   * in question.
   */
  readonly planName = input<string | null>(null);

  readonly saved = output<CsLogEntry>();

  protected readonly periods = CS_RENEW_PERIODS;
  protected readonly CUSTOM = CS_RENEW_PERIOD.custom;

  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(CustomerSuccessApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  /** Filled by the select's own fetch — see the `get_value` binding. */
  protected readonly plans = signal<SellablePlan[]>([]);

  /** What the client is on today, or null once they have lapsed. */
  private readonly subscription = signal<CsSubscription | null>(null);

  /** The form is seeded once; after that it belongs to the user. */
  private seeded = false;
  /**
   * Public because the modal shell renders the submit button.
   *
   * The button belongs in the dialog footer, and a footer projected from
   * in here never reaches the shell — `<sa-modal-shell>` selects
   * `[modalFooter]` from ITS content, and this component IS that content.
   * So the shell owns the button and drives it through these.
   */
  readonly loading = signal(true);
  readonly submitting = signal(false);

  /**
   * Add-on counts, keyed by feature id.
   *
   * Held outside the form because they are a variable-length map rather than a
   * fixed set of controls, and because the total has to recompute as they
   * change — a signal does that for free.
   */
  protected readonly counts = signal<Record<string, number>>({});

  readonly form = this.fb.group({
    plan_id: this.fb.control<Id | null>(null, Validators.required),
    period: this.fb.control<CsRenewPeriod | null>(null, Validators.required),
    end_date: this.fb.control<string | null>(null),
    comment: this.fb.control(''),
    receipt: this.fb.control<File | null>(null),
  });

  private readonly planId = signal<Id | null>(null);

  protected readonly plan = computed(() =>
    this.plans().find((candidate) => candidate.id === this.planId()) ?? null,
  );

  protected readonly features = computed<PlanFeature[]>(() => this.plan()?.features ?? []);

  /**
   * Base price plus every add-on line.
   *
   * A count above the plan's ceiling is excluded rather than clamped, matching
   * how the payload is built — otherwise the figure on screen would not be the
   * figure that gets billed.
   */
  protected readonly total = computed(() => {
    const base = Number(this.plan()?.price ?? 0);
    return this.features().reduce((sum, feature) => sum + this.lineTotal(feature), base);
  });

  constructor() {
    this.form
      .get('plan_id')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        this.planId.set(value);
        // Counts are per-plan: a feature id from the old plan means nothing on
        // the new one, and keeping it would bill for something not offered.
        this.counts.set({});
      });

    // The custom end date is required only for the option that asks for one.
    this.form
      .get('period')!
      .valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((period) => {
        const endDate = this.form.get('end_date')!;
        if (period === CS_RENEW_PERIOD.custom) {
          endDate.addValidators(Validators.required);
        } else {
          endDate.removeValidators(Validators.required);
          endDate.setValue(null);
        }
        endDate.updateValueAndValidity();
      });

    /*
     * Seeds the form once both halves have arrived.
     *
     * They no longer arrive together. The plan list comes through the
     * select's own `api` fetch and the subscription through `load()`, so
     * neither can be waited on from inside the other; this runs when the last
     * of them lands.
     *
     * `plans()` is the one that must be non-empty — the preselect is a lookup
     * into it, and seeding against an empty list would find nothing and never
     * try again, which is the failure this path already had once.
     */
    effect(() => {
      if (this.seeded) return;
      if (this.loading()) return;
      if (!this.plans().length) return;

      this.seeded = true;
      untracked(() => this.seedFrom(this.subscription()));
    });
  }

  /**
   * Inputs are what this needs, so it cannot run any earlier.
   *
   * Both calls used to sit in the constructor, where `grace()` still reads as
   * its declared default rather than what the caller bound — a signal input is
   * not populated until after construction. So the grace branch never once ran,
   * and the shortcut opened with no period and no date. `load()` only worked
   * there because a `queueMicrotask` deferred it past the same problem.
   */
  ngOnInit(): void {
    if (this.grace()) this.applyGrace();
    this.load();
  }

  /** A custom window ending a few days out — the default grace extension. */
  private applyGrace(): void {
    const until = new Date();
    until.setDate(until.getDate() + GRACE_DAYS);
    this.form.patchValue({
      period: CS_RENEW_PERIOD.custom,
      end_date: until.toISOString().slice(0, 10),
    });
  }

  /**
   * The windows a grace extension is normally granted for.
   *
   * Counted in days rather than months because the API is given an end DATE,
   * and days from today is the only reading of "a month" that cannot land on
   * the 31st of a month with thirty.
   */
  protected readonly dayRanges = [
    { days: 3, labelKey: 'hd.cs.actions.range.days3' },
    { days: 7, labelKey: 'hd.cs.actions.range.week' },
    { days: 30, labelKey: 'hd.cs.actions.range.month' },
    { days: 90, labelKey: 'hd.cs.actions.range.months3' },
  ] as const;

  /** Sets the end date that many days out, leaving the calendar to show it. */
  protected setDays(days: number): void {
    const until = new Date();
    until.setDate(until.getDate() + days);
    this.form.get('end_date')!.setValue(until.toISOString().slice(0, 10));
    this.form.markAsDirty();
  }

  protected countOf(feature: PlanFeature): number {
    return this.counts()[String(feature.id)] ?? 0;
  }

  protected setCount(feature: PlanFeature, raw: string | number): void {
    const ceiling = Number(feature.counter ?? 0);
    const next = Math.max(0, Math.min(Number(raw) || 0, ceiling));
    this.counts.update((current) => ({ ...current, [String(feature.id)]: next }));
  }

  protected lineTotal(feature: PlanFeature): number {
    const count = this.countOf(feature);
    // Above the ceiling the line is not billed at all — see `total`.
    if (count > Number(feature.counter ?? 0)) return 0;
    return count * Number(feature.extra_price ?? 0);
  }

  submit(): void {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const value = this.form.getRawValue();
    const { from, to } = this.window(value.period!, value.end_date);

    this.submitting.set(true);
    this.api
      .renew({
        // The API's field is `register_id` but it wants the UUID.
        register_id: this.registerUuid(),
        from,
        to,
        plan_id: value.plan_id!,
        total: this.total(),
        comment: value.comment,
        limits: this.limits(),
        receipt: value.receipt,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (log) => {
          this.submitting.set(false);
          if (log) this.saved.emit(log);
          this.toaster.show({
            message: this.transloco.translate('hd.cs.actions.renewed'),
            icon: 'circle-check',
            type: 'success',
          });
          this.form.reset();
          this.counts.set({});
        },
        error: () => this.submitting.set(false),
      });
  }

  /**
   * Every feature on the plan, including the ones set to zero.
   *
   * The server reads this as the complete add-on state for the new period, so
   * omitting an untouched feature would silently drop an add-on the client
   * already had.
   */
  private limits(): Record<string, CsRenewLimit> {
    const limits: Record<string, CsRenewLimit> = {};
    for (const feature of this.features()) {
      const key = feature.module ?? String(feature.id);
      const count = this.countOf(feature);
      limits[key] = {
        id: feature.id,
        count: count <= Number(feature.counter ?? 0) ? count : 0,
        amount: Number(feature.extra_price ?? 0),
      };
    }
    return limits;
  }

  /** Turns the chosen option into the actual window the API is sent. */
  private window(period: CsRenewPeriod, endDate: string | null): { from: string; to: string } {
    const today = new Date();

    if (period === CS_RENEW_PERIOD.fromExpiry && this.expireAt()) {
      // The no-gap renewal: the new period picks up where the old one ends.
      const start = new Date(this.expireAt()!);
      const end = new Date(start);
      end.setFullYear(end.getFullYear() + 1);
      return { from: start.toISOString(), to: end.toISOString() };
    }

    const end = new Date(today);
    if (period === CS_RENEW_PERIOD.twoYears) end.setFullYear(end.getFullYear() + 2);
    else if (period === CS_RENEW_PERIOD.custom && endDate) end.setTime(new Date(endDate).getTime());
    else end.setFullYear(end.getFullYear() + 1);

    return { from: today.toISOString(), to: end.toISOString() };
  }

  /**
   * What the client is on today, which is what lets the form open on their
   * existing setup rather than empty. The plan list is no longer fetched here
   * — the select fetches it through the cache, under `api="plans"`.
   *
   * A failure is not fatal and deliberately does not blank the form: a lapsed
   * client has no subscription to read, and a lapsed client is exactly who the
   * grace shortcut is opened for. The preselect falls through to `planName`.
   */
  private load(): void {
    this.api
      .subscription(this.registerId())
      .pipe(
        catchError(() => of(null as CsSubscription | null)),
        takeUntilDestroyed(this.destroyRef),
      )
      .subscribe((current) => {
        this.subscription.set(current);
        this.loading.set(false);
      });
  }

  /**
   * Finds the client's current plan in the sellable list.
   *
   * By id first, compared as strings. `CsSubscription.id` is the PLAN id —
   * the same lookup the legacy did against `select/plans` — but the two
   * responses disagree on whether an id is a number or a string, so `===`
   * found nothing and the form opened with no plan chosen.
   *
   * By name second, for when there is no subscription to read at all. A
   * lapsed client has none, and a lapsed client is exactly who the grace
   * shortcut is opened for; the client detail response carries the plan name
   * and no plan id, so the name is all there is to go on.
   */
  private matchPlan(current: CsSubscription | null): SellablePlan | undefined {
    if (current) {
      const byId = this.plans().find((plan) => String(plan.id) === String(current.id));
      if (byId) return byId;
    }

    // Most specific name first: what the subscription calls the plan, then what
    // the client record calls it. The second is all there is when the
    // subscription read came back empty.
    for (const candidate of [current?.name, this.planName()]) {
      const name = (candidate ?? '').trim();
      if (!name) continue;

      const byName = this.plans().find((plan) => planNames(plan).includes(name));
      if (byName) return byName;
    }

    return undefined;
  }

  private seedFrom(current: CsSubscription | null): void {
    const match = this.matchPlan(current);
    if (!match) return;

    this.form.get('plan_id')!.setValue(match.id);

    // With no subscription there is nothing to seed the add-on counts from, so
    // they stay at zero. The plan is still chosen, which is the part the grace
    // shortcut depends on.
    if (!current) return;

    const seeded: Record<string, number> = {};
    for (const feature of match.features ?? []) {
      const existing = current.features?.find((f) => String(f.id) === String(feature.id));
      // `null` means unlimited on the current plan, which is not a count the
      // add-on picker can express — it starts from zero rather than guessing.
      seeded[String(feature.id)] = Number(existing?.count ?? 0) || 0;
    }
    this.counts.set(seeded);
  }
}

/** Every label a plan answers to — `{ ar, en }`, a plain name, or a label. */
function planNames(plan: SellablePlan): string[] {
  const name = plan.name as unknown;
  const pair =
    name && typeof name === 'object'
      ? Object.values(name as Record<string, string>)
      : [name as string];

  return [...pair, plan.label]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean);
}
