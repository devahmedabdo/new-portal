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
import { AttendanceApi } from '../data-access/hr.api';
import {
  AttendanceEnums,
  AttendancePayload,
  AttendanceRow,
  AttendanceStatus,
  isWorkedStatus,
} from '../data-access/hr.models';

interface AttendanceModalData {
  value: string;
}

interface AttendanceFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  date: string;
  attendanceStatus: AttendanceStatus;
  checkIn: string;
  checkOut: string;
  notes: string;
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

/**
 * The two orderings the server refuses on `checkOut`, said before Save.
 *
 * A check-out with no check-in is meaningless, and one at or before the arrival
 * is not a shift. Neither needs the server to notice.
 */
function timesValidator(group: AbstractControl): ValidationErrors | null {
  const status = group.get('attendanceStatus')?.value as AttendanceStatus;
  // The other statuses have their times cleared server-side, so an ordering
  // rule about them would be about values that are about to be discarded.
  if (!isWorkedStatus(status)) return null;

  const inAt = text(group.get('checkIn')?.value);
  const outAt = text(group.get('checkOut')?.value);
  if (!outAt) return null;
  if (!inAt) return { checkOutWithoutCheckIn: true };
  return outAt <= inAt ? { checkOutBeforeCheckIn: true } : null;
}

/**
 * Record or correct one employee's day.
 *
 * `employeeId` and `date` ARE THE RECORD'S IDENTITY — the server's unique index
 * is built on the pair — so both are fixed once the row exists. Correcting
 * either means deleting the row and re-entering it, which is also the only
 * version of that change an auditor can follow.
 *
 * THE FOUR MINUTE COUNTS ARE NOT HERE. Lateness, early leaving, worked and
 * overtime minutes are scored by the server against the shift that applied on
 * the date; a form that could set them could award its own overtime.
 *
 * Marking a day `present` WITH NO TIMES is a real and common entry, not an
 * incomplete one: a clerk ticking a name on a paper sheet is asserting the
 * person did their hours, and the server scores it as the shift's full
 * duration. Scoring it as zero would quietly zero their pay.
 *
 * Switching to a status that is not worked clears the times and zeroes the
 * counts server-side, so the form clears its own time fields to match rather
 * than showing values that are about to be discarded.
 */
@Component({
  selector: 'app-attendance-form-modal',
  templateUrl: './attendance-form-modal.html',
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
    provideFormStore<AttendanceRow | null, AttendanceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            employeeId: fb.control<ObjectId | null>(null, Validators.required),
            date: fb.control('', Validators.required),
            attendanceStatus: fb.control<AttendanceStatus>('present'),
            checkIn: fb.control(''),
            checkOut: fb.control(''),
            notes: fb.control(''),
          },
          { validators: timesValidator },
        );
      },
      load: () => {
        const { value } = inject<AttendanceModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(AttendanceApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              date: (row.date ?? '').slice(0, 10),
              attendanceStatus: row.attendanceStatus,
              // Raw instants: the picker parses them and re-emits in the
              // factory's own timezone, which is the one the server runs in.
              checkIn: row.checkIn ?? '',
              checkOut: row.checkOut ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              employeeId: null,
              date: '',
              attendanceStatus: 'present' as AttendanceStatus,
              checkIn: '',
              checkOut: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as AttendanceFormValue;
        const api = inject(AttendanceApi);
        const worked = isWorkedStatus(v.attendanceStatus);

        /*
         * Null, not omitted, on the statuses that are not worked: the server
         * clears the times anyway, and sending null says so explicitly rather
         * than leaving a stale check-in in place on an edit.
         */
        const times = {
          checkIn: worked ? text(v.checkIn) || null : null,
          checkOut: worked ? text(v.checkOut) || null : null,
        };

        if (v.id) {
          return api.update(v.id, {
            attendanceStatus: v.attendanceStatus,
            ...times,
            notes: text(v.notes),
          });
        }

        const body: AttendancePayload = {
          employeeId: v.employeeId as ObjectId,
          date: text(v.date).slice(0, 10),
          attendanceStatus: v.attendanceStatus,
          ...times,
          notes: text(v.notes),
        };
        return api.create(body);
      },
      successToastKey: 'factory.attendance.saved',
      embedded: true,
    }),
  ],
})
export class AttendanceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<AttendanceRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AttendanceModalData>(DIALOG_DATA).value === 'new';
  protected readonly worked = isWorkedStatus;

  protected readonly enums = signal<AttendanceEnums>({
    statuses: [],
    sources: [],
    registeredSources: [],
  });

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Identity, not data — see the class note.
    if (!this.isNew) {
      this.form.get('employeeId')?.disable();
      this.form.get('date')?.disable();
    }

    inject(AttendanceApi)
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    /*
     * Clear the times when the day stops being a worked one. The server does
     * this regardless; doing it here too means the form never shows a check-in
     * that the save is about to discard.
     */
    this.form
      .get('attendanceStatus')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((status) => {
        if (isWorkedStatus(status as AttendanceStatus)) return;
        this.form.get('checkIn')?.setValue('');
        this.form.get('checkOut')?.setValue('');
      });

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
