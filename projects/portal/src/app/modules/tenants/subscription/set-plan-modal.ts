import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { LocalizedPipe } from '@space/core-translate';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, Select, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { PlansApi, SubscriptionsApi } from '../../plans/data-access/plans.api';
import { BillingPeriod, isOffline, PlanRow } from '../../plans/data-access/plans.models';
import { CountryCode, countryOf } from '../../../core/models/countries';

/** A package this customer may be put on: online, and of its country (`LEGACY` of none). */
export const subscribable = (plan: PlanRow, country: CountryCode | undefined): boolean =>
  !isOffline(plan) && (plan.code === 'LEGACY' || countryOf(plan.country) === countryOf(country));

export interface SetPlanData {
  tenantId: ObjectId;
  /** The plan the lab is on now, so the select opens on it. */
  currentPlanCode?: string;
  currentPeriod?: BillingPeriod;
  /** The customer's country: only its packages are offered (the server refuses another's). Absent: Egypt. */
  country?: CountryCode;
}

/**
 * Put a laboratory on a plan — assign, upgrade, downgrade, or start a trial.
 *
 * This is the OPERATOR path, and it differs from the tenant-side
 * `POST /portal/subscription/change-plan` in one important way: it takes effect
 * immediately rather than raising a pending invoice and waiting for the money.
 * An operator setting a plan here is the authority, which is exactly what makes
 * it the tool for fixing a lab's billing by hand.
 *
 * The plan is chosen by CODE, not id — the endpoint takes `planCode`, and a code
 * is what an operator reads off a contract.
 *
 * Every plan is offered here, including retired (`isPublic: false`) ones. That
 * is deliberate: retirement hides a plan from the tenant-side upgrade screen so
 * customers cannot pick it themselves, but an operator moving a lab onto a
 * grandfathered package is the whole reason a retired plan still exists.
 */
@Component({
  selector: 'app-set-plan-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    Select,
    Option,
    Selection,
    Alert,
    LocalizedPipe,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('portal.subscription.setPlan.title')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="neutral">{{ t('portal.subscription.setPlan.hint') }}</sa-alert>

          <sa-select
            formControlName="planCode"
            [required]="true"
            [show_search]="true"
            [label]="t('portal.subscription.setPlan.plan')"
          >
            @for (plan of plans(); track plan._id) {
              <sa-option
                [value]="plan.code"
                [label]="(plan.name | localized) + ' · ' + plan.code"
                [hint]="planHint(plan, t)"
              ></sa-option>
            }
          </sa-select>

          <sa-select
            formControlName="period"
            [required]="true"
            [label]="t('portal.subscription.setPlan.period')"
          >
            <sa-option value="monthly" [label]="t('portal.plans.period.monthly')"></sa-option>
            <sa-option value="yearly" [label]="t('portal.plans.period.yearly')"></sa-option>
          </sa-select>

          <div class="rounded-lg border border-edge p-3">
            <sa-selection type="switch" formControlName="trial">
              <span class="text-sm text-ink">{{ t('portal.subscription.setPlan.trial') }}</span>
            </sa-selection>
            <!--
              A trial runs for the plan's own trialDays and then lapses like any
              other period — it is not a separate lifecycle.
            -->
            <p class="mt-1 text-xs text-ink-secondary">
              {{ t('portal.subscription.setPlan.trialHint') }}
            </p>
          </div>

          @if (loadFailed()) {
            <sa-alert color="error">{{ t('portal.subscription.setPlan.plansFailed') }}</sa-alert>
          }
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, unknown>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<SetPlanData>(DIALOG_DATA);
        return fb.group({
          planCode: fb.control(data.currentPlanCode ?? '', Validators.required),
          period: fb.control<BillingPeriod>(data.currentPeriod ?? 'monthly', Validators.required),
          trial: fb.control(false),
        });
      },
      submit: (value) => {
        const v = value as { planCode: string; period: BillingPeriod; trial: boolean };
        const { tenantId } = inject<SetPlanData>(DIALOG_DATA);
        return inject(SubscriptionsApi).setPlan(tenantId, {
          planCode: v.planCode,
          period: v.period,
          trial: v.trial,
        });
      },
      successToastKey: 'portal.subscription.setPlan.done',
      embedded: true,
    }),
  ],
})
export class SetPlanModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;

  private readonly api = inject(PlansApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly data = inject<SetPlanData>(DIALOG_DATA);

  protected readonly plans = signal<PlanRow[]>([]);
  protected readonly loadFailed = signal(false);

  constructor() {
    // `limit: 100` is the server's cap. The platform sells a handful of
    // packages, so this is the whole catalogue rather than a first page.
    this.api
      .list({ limit: 100, sort: { key: 'sortOrder', type: 'asc' } })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        // What a customer can be SUBSCRIBED to: its own country's online packages (an offline one is a
        // licence, issued from its licences) — and the grandfather plan, which belongs to no country.
        next: (page) => this.plans.set(page.items.filter((plan) => subscribable(plan, this.data.country))),
        error: () => this.loadFailed.set(true),
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  /** Feature count, quota headline and a retired marker, on one line. */
  protected planHint(plan: PlanRow, t: (key: string, params?: object) => string): string {
    const parts = [t('portal.subscription.setPlan.featureCount', { count: plan.features?.length ?? 0 })];
    // `null` is unlimited — never render it as a number.
    const users = plan.limits?.users;
    parts.push(
      typeof users === 'number'
        ? `${t('portal.plans.limits.users')}: ${users}`
        : `${t('portal.plans.limits.users')}: ${t('portal.plans.limits.unlimited')}`,
    );
    if (!plan.isPublic) parts.push(t('portal.plans.visibility.retired'));
    return parts.join(' · ');
  }
}
