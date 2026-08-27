import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl } from '@space-ui/ui';
import { of } from 'rxjs';

import { BannedNamesApi } from '../data-access/settings.api';
import { BannedNameRow } from '../data-access/settings.models';

/**
 * Add a banned name. Create and delete only — the API offers no update, and
 * editing a banned string is indistinguishable from banning a different one.
 */
@Component({
  selector: 'app-banned-name-form-modal',
  templateUrl: './banned-name-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  providers: [
    provideFormStore<BannedNameRow | null, BannedNameRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({ name: fb.control('', Validators.required) });
      },
      load: () => of(null),
      toForm: () => ({ name: '' }),
      submit: (value) => inject(BannedNamesApi).create(value as { name: string }),
      successToastKey: 'hd.settings.bannedNames.saved',
      embedded: true,
    }),
  ],
})
export class BannedNameFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<BannedNameRow | null, unknown>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
