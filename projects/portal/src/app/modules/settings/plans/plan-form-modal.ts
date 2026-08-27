import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { SaControl, Selection, StatusChanger } from '@space-ui/ui';
import { of } from 'rxjs';

import { PlansApi } from '../data-access/settings.api';
import { EMPTY_LOCALIZED, PlanPayload, PlanRow, RecordStatus } from '../data-access/settings.models';

interface PlanModalData {
  /** `'new'`, or the plan being edited. */
  value: 'new' | PlanRow;
}

/**
 * Create / edit a plan.
 *
 * Add-ons are not here: they go through `plans/attach` in their own modal, and
 * a create call that carried them would have to be two requests with the plan
 * left half-made if the second failed.
 *
 * `status` only appears when editing — the API's create takes no status and a
 * new plan is active by definition.
 */
@Component({
  selector: 'app-plan-form-modal',
  templateUrl: './plan-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    StatusChanger,
  ],
  providers: [
    provideFormStore<PlanRow | null, PlanRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          description: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          price: fb.control<number | null>(null, [Validators.required, Validators.min(0)]),
          best_choice: fb.control(false),
          newable: fb.control(false),
          status: fb.control<RecordStatus>(1),
        });
      },
      load: () => {
        const { value } = inject<PlanModalData>(DIALOG_DATA);
        return of(value === 'new' ? null : value);
      },
      toForm: (row) => ({
        name: row?.name ?? { ...EMPTY_LOCALIZED },
        description: row?.description ?? { ...EMPTY_LOCALIZED },
        price: row?.price != null ? Number(row.price) : null,
        best_choice: !!row?.best_choice,
        newable: !!row?.newable,
        status: row ? (row.status ?? 1) : 1,
      }),
      submit: (value) => {
        const v = value as {
          name: { ar: string; en: string };
          description: { ar: string; en: string };
          price: number | null;
          best_choice: boolean;
          newable: boolean;
          status: RecordStatus;
        };
        const { value: target } = inject<PlanModalData>(DIALOG_DATA);
        const api = inject(PlansApi);

        const body: PlanPayload = {
          name: v.name,
          description: v.description,
          price: v.price,
          best_choice: v.best_choice,
          newable: v.newable,
        };

        if (target === 'new') return api.create(body);
        return api.update(target.uuid, { ...body, status: v.status });
      },
      successToastKey: 'hd.settings.plans.saved',
      embedded: true,
    }),
  ],
})
export class PlanFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<PlanRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PlanModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => this.dialogRef.close(true));
  }
}
