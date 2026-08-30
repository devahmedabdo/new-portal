import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Alert, Datepicker, SaControl } from '@space-ui/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { EmployeesApi } from '../data-access/hr.api';

export interface TerminateData {
  employeeId: ObjectId;
  name: string;
}

/**
 * End somebody's employment (`PATCH /employees/:id/terminate`).
 *
 * Its own route and its own dialog because ending employment is a decision, not
 * a field edit — it earns a line in the audit log rather than being buried in a
 * payload that also changed a phone number.
 *
 * Two consequences the alert spells out, because neither is reversible by
 * simply editing the record back:
 *
 * - the person is CLEARED from `managerId` on every department and section they
 *   headed, so those lists are stale afterwards;
 * - their direct reports are deliberately LEFT pointing at them. "Who did this
 *   person report to last month" is a question the record still has to answer,
 *   and reassigning a team is a decision for whoever takes it over, not a side
 *   effect of a leaving date.
 *
 * They stay in every list and every report; they drop out of `/lookup`.
 */
@Component({
  selector: 'app-terminate-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Alert,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('factory.employees.terminate')" size="md" variant="center">
        <form appForm [formGroup]="form" class="grid gap-4">
          <sa-alert color="warning">
            {{ t('factory.employees.terminateHint', { name: data.name }) }}
          </sa-alert>

          <sa-datepicker
            formControlName="terminationDate"
            [range]="false"
            [required]="true"
            [label]="t('factory.employees.fields.terminationDate')"
            [hint]="t('factory.employees.fields.terminationDateHint')"
          ></sa-datepicker>

          <sa-control
            formControlName="terminationReason"
            [label]="t('factory.employees.fields.terminationReason')"
          ></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<null, unknown>({
      form: () =>
        inject(NonNullableFormBuilder).group({
          terminationDate: ['', Validators.required],
          terminationReason: [''],
        }),
      submit: (value) => {
        const v = value as { terminationDate: string; terminationReason: string };
        const { employeeId } = inject<TerminateData>(DIALOG_DATA);
        return inject(EmployeesApi).terminate(employeeId, {
          terminationDate: v.terminationDate,
          terminationReason: v.terminationReason?.trim() || undefined,
        });
      },
      successToastKey: 'factory.employees.terminated',
      embedded: true,
    }),
  ],
})
export class TerminateModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, unknown>;
  protected readonly form = this.store.form;
  protected readonly data = inject<TerminateData>(DIALOG_DATA);

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      // Truthy so the list refetches: this write also changed the departments
      // and sections this person headed.
      .subscribe(() => this.dialogRef.close(true));
  }
}
