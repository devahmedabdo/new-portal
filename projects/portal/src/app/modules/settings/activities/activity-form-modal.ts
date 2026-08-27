import { DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl } from '@space-ui/ui';
import { of } from 'rxjs';

import { ActivitiesApi } from '../data-access/settings.api';
import { ActivityRow, EMPTY_LOCALIZED } from '../data-access/settings.models';

/**
 * Create an activity.
 *
 * Create-only on purpose: the API exposes POST and DELETE for activities but
 * no update, so offering an edit action would fail at the wire.
 */
@Component({
  selector: 'app-activity-form-modal',
  templateUrl: './activity-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl],
  providers: [
    provideFormStore<ActivityRow | null, ActivityRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
        });
      },
      load: () => of(null),
      toForm: () => ({ name: { ...EMPTY_LOCALIZED } }),
      submit: (value) =>
        inject(ActivitiesApi).create(value as { name: { ar: string; en: string } }),
      successToastKey: 'hd.settings.activities.saved',
      embedded: true,
    }),
  ],
})
export class ActivityFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ActivityRow | null, unknown>;
  protected readonly form = this.store.form;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
