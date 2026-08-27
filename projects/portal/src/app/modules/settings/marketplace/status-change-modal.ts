import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Option, SaControl, Select } from '@space-ui/ui';
import { of } from 'rxjs';

import { MarketplaceApi } from '../data-access/settings.api';
import {
  MARKETPLACE_STATUS,
  MARKETPLACE_STATUSES,
  MarketplaceStatus,
  MarketplaceStatusPayload,
} from '../data-access/settings.models';

export interface StatusChangeData {
  uuid: string;
  name: string;
  current: MarketplaceStatus;
}

/**
 * Move one app to another review state.
 *
 * The legacy did this with a dropdown of every status plus a separate confirm
 * dialog that appeared only for "cancelled" — so the reason field lived in a
 * different component from the status it explained. One form holds both here,
 * and the reason turns required exactly when it is actually required.
 */
@Component({
  selector: 'app-status-change-modal',
  templateUrl: './status-change-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option],
  providers: [
    provideFormStore<null, unknown>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          status: fb.control<MarketplaceStatus | null>(null, Validators.required),
          reason: fb.control(''),
        });
      },
      load: () => of(null),
      submit: (value) => {
        const { status, reason } = value as { status: MarketplaceStatus; reason: string };
        const { uuid } = inject<StatusChangeData>(DIALOG_DATA);
        // `reason` is only meaningful on a cancellation; sending it otherwise
        // would attach an explanation to a state that never displays one.
        const payload: MarketplaceStatusPayload = { status };
        if (status === MARKETPLACE_STATUS.cancelled && reason.trim()) {
          payload.reason = reason.trim();
        }
        return inject(MarketplaceApi).setStatus(uuid, payload);
      },
      successToastKey: 'hd.settings.marketplace.statusChanged',
      embedded: true,
    }),
  ],
})
export class StatusChangeModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;
  protected readonly data = inject<StatusChangeData>(DIALOG_DATA);

  /** Every state except the one it is already in. */
  protected readonly options = MARKETPLACE_STATUSES.filter((s) => s !== this.data.current);

  protected readonly CANCELLED = MARKETPLACE_STATUS.cancelled;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    const destroyRef = inject(DestroyRef);
    const reason = this.form.get('reason')!;

    this.form
      .get('status')!
      .valueChanges.pipe(takeUntilDestroyed(destroyRef))
      .subscribe((status) => {
        // Cancelling is the one transition the developer cannot reverse, so it
        // is the one that has to say why.
        if (status === MARKETPLACE_STATUS.cancelled) {
          reason.addValidators(Validators.required);
        } else {
          reason.removeValidators(Validators.required);
          reason.setValue('');
        }
        reason.updateValueAndValidity();
      });

    this.store.saved$.pipe(takeUntilDestroyed(destroyRef)).subscribe(() => this.dialogRef.close(true));
  }

  protected get needsReason(): boolean {
    return this.form.get('status')!.value === MARKETPLACE_STATUS.cancelled;
  }
}
