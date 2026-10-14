import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { LeaveRequestsApi } from '../data-access/hr.api';
import {
  LeaveRequestPayload,
  LeaveRequestRow,
  LeaveTypeLookup,
} from '../data-access/hr.models';

interface RequestModalData {
  value: string;
  /**
   * Pre-selected employee, when the caller already knows who this is for — the
   * employee profile's tabs open every one of these forms.
   *
   * Seeded in `form()` rather than in `toForm()`, which does not run in an
   * injection context; the "new record" branch there omits `employeeId` so the
   * store's `patchValue` cannot overwrite the seed.
   */
  employeeId?: ObjectId;
}

interface RequestFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  leaveTypeId: ObjectId | null;
  startDate: string;
  endDate: string;
  reason: string;
  notes: string;
}

function day(value: unknown): string {
  return String(value ?? '').trim().slice(0, 10);
}

/**
 * The two orderings the server refuses, checked before Save.
 *
 * Overlap and balance are NOT checked here — only the server knows the other
 * requests and the balance they charge.
 */
function rangeValidator(group: AbstractControl): ValidationErrors | null {
  const from = day(group.get('startDate')?.value);
  const to = day(group.get('endDate')?.value);
  if (!from || !to) return null;
  if (to < from) return { endBeforeStart: true };
  // Charging two balance rows means moving two rows together, which is the
  // operation to avoid without transactions — so the API refuses it outright.
  if (from.slice(0, 4) !== to.slice(0, 4)) return { spansTwoYears: true };
  return null;
}

/**
 * Raise or amend a leave request.
 *
 * `numberOfDays` IS NOT ON THIS FORM. The server counts working days in the
 * range, skipping the employee's days off as recorded on the shift they held
 * for each date — this number is what the balance is charged, so letting the
 * client state it would let it state its own cost. It comes back on the
 * response.
 *
 * CREATION MAY BE AN APPROVAL. A type with `requiresApproval: false` produces a
 * request that is already approved, with the decision recorded — the model for a
 * documented sick day logged after the fact. The form warns when the chosen type
 * behaves that way, because "submit" then means something stronger than asking.
 *
 * Editing is possible only while the request is pending; the list hides the
 * action otherwise, and the API refuses it regardless.
 */
@Component({
  selector: 'app-leave-request-form-modal',
  templateUrl: './leave-request-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Select,
    Option,
    Alert,
  ],
  providers: [
    provideFormStore<LeaveRequestRow | null, LeaveRequestRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            employeeId: fb.control<ObjectId | null>(

              inject<RequestModalData>(DIALOG_DATA).employeeId ?? null,

              Validators.required,

            ),
            leaveTypeId: fb.control<ObjectId | null>(null, Validators.required),
            startDate: fb.control('', Validators.required),
            endDate: fb.control('', Validators.required),
            reason: fb.control(''),
            notes: fb.control(''),
          },
          { validators: rangeValidator },
        );
      },
      load: () => {
        const { value } = inject<RequestModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(LeaveRequestsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              leaveTypeId: row.leaveTypeId,
              startDate: (row.startDate ?? '').slice(0, 10),
              endDate: (row.endDate ?? '').slice(0, 10),
              reason: row.reason ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              // employeeId is omitted on purpose — see the note on the modal data.
              leaveTypeId: null,
              startDate: '',
              endDate: '',
              reason: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as RequestFormValue;
        const api = inject(LeaveRequestsApi);

        const common = {
          leaveTypeId: v.leaveTypeId as ObjectId,
          startDate: day(v.startDate),
          endDate: day(v.endDate),
          reason: v.reason?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
        };

        // `employeeId` cannot be changed at all — whose leave this is is not an
        // edit.
        if (v.id) return api.update(v.id, common);

        const body: LeaveRequestPayload = { ...common, employeeId: v.employeeId as ObjectId };
        return api.create(body);
      },
      successToastKey: 'factory.leaveRequests.saved',
      embedded: true,
    }),
  ],
})
export class LeaveRequestFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    LeaveRequestRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<RequestModalData>(DIALOG_DATA).value === 'new';

  /** The chosen type's flags, so the form can warn before anything is sent. */
  protected readonly chosenType = signal<LeaveTypeLookup | null>(null);

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    if (!this.isNew) this.form.get('employeeId')?.disable();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  /**
   * Remember the picked type from the select's own loaded rows.
   *
   * The lookup carries the behavioural flags precisely so a form can warn
   * without a second call — this reads them off the option that was chosen.
   */
  protected onTypePicked(options: readonly LeaveTypeLookup[]): void {
    const id = this.form.get('leaveTypeId')?.value as ObjectId | null;
    this.chosenType.set(options.find((option) => option._id === id) ?? null);
  }
}
