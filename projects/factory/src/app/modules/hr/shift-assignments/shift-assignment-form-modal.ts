import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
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
import { ShiftAssignmentsApi } from '../data-access/hr.api';
import { ShiftAssignmentPayload, ShiftAssignmentRow } from '../data-access/hr.models';

interface AssignmentModalData {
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

interface AssignmentFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  shiftId: ObjectId | null;
  effectiveFrom: string;
  effectiveTo: string;
  notes: string;
}

/** The datepicker yields `yyyy-MM-dd`; anything else is not a usable day key. */
function day(value: unknown): string {
  return String(value ?? '').trim().slice(0, 10);
}

/**
 * The end may not precede the start — the server refuses it on `effectiveTo`,
 * and there is no reason to make somebody press Save to find that out.
 *
 * Overlap is NOT checked here: only the server knows the other periods.
 */
function periodValidator(group: AbstractControl): ValidationErrors | null {
  const from = day(group.get('effectiveFrom')?.value);
  const to = day(group.get('effectiveTo')?.value);
  if (!from || !to) return null;
  return to < from ? { endBeforeStart: true } : null;
}

/**
 * Open or edit a period on the shift timeline.
 *
 * THE END DATE CHANGES WHAT THIS REQUEST MEANS, which is why the form says so
 * rather than treating it as an ordinary optional field:
 *
 * - **Left empty — a succession.** The server closes the running period the day
 *   before this one starts. "Move this person to nights from the 1st" is one
 *   request; the old period ends by itself.
 * - **Filled in — an insertion** of a bounded period. It never truncates
 *   anything: if it overlaps an existing period the whole request is rejected,
 *   because silently cutting the running period short would re-score every day
 *   inside it against the wrong shift.
 *
 * `employeeId` is fixed once the period exists. Moving a period to another
 * person would rewrite whose attendance a whole stretch of days explains, so
 * the API refuses it and the field is disabled on edit rather than sending a
 * value the server would reject.
 *
 * Note that setting a shift on the EMPLOYEE form opens a period too — from
 * their hire date on create, from today on a transfer. This screen is for the
 * case those cannot express: a back-dated or bounded period.
 */
@Component({
  selector: 'app-shift-assignment-form-modal',
  templateUrl: './shift-assignment-form-modal.html',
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
    provideFormStore<ShiftAssignmentRow | null, ShiftAssignmentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            employeeId: fb.control<ObjectId | null>(

              inject<AssignmentModalData>(DIALOG_DATA).employeeId ?? null,

              Validators.required,

            ),
            shiftId: fb.control<ObjectId | null>(null, Validators.required),
            effectiveFrom: fb.control('', Validators.required),
            effectiveTo: fb.control(''),
            notes: fb.control(''),
          },
          { validators: periodValidator },
        );
      },
      load: () => {
        const { value } = inject<AssignmentModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ShiftAssignmentsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              shiftId: row.shiftId,
              effectiveFrom: (row.effectiveFrom ?? '').slice(0, 10),
              effectiveTo: (row.effectiveTo ?? '').slice(0, 10),
              notes: row.notes ?? '',
            }
          : {
              id: null,
              // employeeId is omitted on purpose — see the note on the modal data.
              shiftId: null,
              effectiveFrom: '',
              // Empty by default: "from now on" is the common case, and it is
              // the one the server can complete on its own.
              effectiveTo: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as AssignmentFormValue;
        const api = inject(ShiftAssignmentsApi);

        const to = day(v.effectiveTo);
        const period = {
          shiftId: v.shiftId as ObjectId,
          effectiveFrom: day(v.effectiveFrom),
          notes: v.notes?.trim() ?? '',
        };

        if (v.id) {
          /*
           * Explicit null on an update, because clearing the end date is how a
           * bounded period is reopened as the current one — omitting the key
           * would leave the stored end in place.
           */
          return api.update(v.id, { ...period, effectiveTo: to || null });
        }

        const body: ShiftAssignmentPayload = { ...period, employeeId: v.employeeId as ObjectId };
        /*
         * OMITTED, not null: an absent `effectiveTo` is what makes this a
         * succession rather than a bounded insertion.
         */
        if (to) body.effectiveTo = to;
        return api.create(body);
      },
      successToastKey: 'factory.shiftAssignments.saved',
      embedded: true,
    }),
  ],
})
export class ShiftAssignmentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ShiftAssignmentRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AssignmentModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // The person a period explains is fixed once it exists — see the class note.
    if (!this.isNew) this.form.get('employeeId')?.disable();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
