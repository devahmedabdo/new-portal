import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl } from '@space-ui/ui';
import { of } from 'rxjs';

import { SalesApi } from './data-access/sales.api';
import { SalesRequestRow } from './data-access/sales.models';

interface ResendModalData {
  row: SalesRequestRow;
}

/**
 * Re-send the activation email.
 *
 * The address is editable because the usual reason for resending is that the
 * first one was wrong — sending the same email again would not help.
 */
@Component({
  selector: 'app-resend-email-modal',
  templateUrl: './resend-email-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  providers: [
    provideFormStore<SalesRequestRow, unknown>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          email: fb.control('', [Validators.required, Validators.email]),
        });
      },
      load: () => of(inject<ResendModalData>(DIALOG_DATA).row),
      toForm: (row) => ({ email: row?.client?.email ?? '' }),
      submit: (value) => {
        const { row } = inject<ResendModalData>(DIALOG_DATA);
        return inject(SalesApi).resend(row.uuid, value as { email: string });
      },
      successToastKey: 'hd.sales.resent',
      embedded: true,
    }),
  ],
})
export class ResendEmailModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<SalesRequestRow, unknown>;
  protected readonly form = this.store.form;
  protected readonly row = inject<ResendModalData>(DIALOG_DATA).row;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
