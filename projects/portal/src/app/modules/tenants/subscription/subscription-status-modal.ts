import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/admin.models';
import { SubscriptionsApi } from '../../plans/data-access/plans.api';
import { SubscriptionStatus, SUBSCRIPTION_STATUSES } from '../../plans/data-access/plans.models';

export interface SubscriptionStatusData {
  tenantId: ObjectId;
  currentStatus?: SubscriptionStatus;
}

/**
 * The manual billing-status override.
 *
 * This exists because the automatic lifecycle deliberately cannot reach the one
 * status that matters most. A scheduled job walks a subscription
 * `active → grace → expired`, and expiry stops at READ-ONLY: the lab keeps
 * reading and printing every visit, result and report, and only new writes are
 * refused. Nothing a date can do will ever block a login.
 *
 * `suspended` does block a login, and it is reachable only from here — an
 * operator taking a deliberate action, with a note saying why. A laboratory is
 * legally required to produce its records, so cutting one off is a decision a
 * person makes, never a consequence of a late invoice.
 *
 * The note is strongly encouraged for that reason: it is the only record of the
 * operator's reasoning, and the next person to look at this lab will need it.
 */
@Component({
  selector: 'app-subscription-status-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    Select,
    Option,
    SaControl,
    Alert,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell
        [title]="t('portal.subscription.status.title')"
        size="md"
        variant="center"
      >
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-select
            formControlName="status"
            [required]="true"
            [label]="t('portal.subscription.status.field')"
          >
            @for (status of statuses; track status) {
              <sa-option
                [value]="status"
                [label]="t('portal.subscription.' + status)"
                [hint]="t('portal.subscription.effect.' + status)"
              ></sa-option>
            }
          </sa-select>

          @if (blocksLogin()) {
            <!--
              The only status that refuses a login. Everything else, expiry
              included, leaves the lab able to read and print its records.
            -->
            <sa-alert color="error">{{ t('portal.subscription.status.suspendWarning') }}</sa-alert>
          }

          <sa-control
            formControlName="notes"
            type="textarea"
            [rows]="3"
            [label]="t('portal.subscription.status.notes')"
            [hint]="t('portal.subscription.status.notesHint')"
          ></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, unknown>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const data = inject<SubscriptionStatusData>(DIALOG_DATA);
        return fb.group({
          status: fb.control<SubscriptionStatus>(
            data.currentStatus ?? 'active',
            Validators.required,
          ),
          notes: fb.control(''),
        });
      },
      submit: (value) => {
        const v = value as { status: SubscriptionStatus; notes: string };
        const { tenantId } = inject<SubscriptionStatusData>(DIALOG_DATA);
        return inject(SubscriptionsApi).setStatus(tenantId, {
          status: v.status,
          // An empty note is dropped rather than stored as a blank string.
          ...(v.notes.trim() ? { notes: v.notes.trim() } : {}),
        });
      },
      successToastKey: 'portal.subscription.status.done',
      embedded: true,
    }),
  ],
})
export class SubscriptionStatusModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;
  protected readonly statuses = SUBSCRIPTION_STATUSES;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  private readonly status = toSignal(this.form.get('status')!.valueChanges, {
    initialValue: this.form.get('status')!.value as SubscriptionStatus,
  });

  /** Suspension is the only state that refuses a login — it gets a warning. */
  protected readonly blocksLogin = computed(() => this.status() === 'suspended');

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
