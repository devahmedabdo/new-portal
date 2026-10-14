import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select, Selection, Timepicker } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { OvertimeApi } from '../data-access/hr.api';
import { OvertimePayload, OvertimeRow } from '../data-access/hr.models';

interface OvertimeModalData {
  value: string;
}

interface OvertimeFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  fromAttendance: boolean;
  attendanceId: string;
  date: string;
  startTime: string;
  endTime: string;
  minutes: number | string;
  rate: number | string;
  hourlyRate: number | string;
  reason: string;
  notes: string;
}

function num(value: unknown): number | undefined {
  if (value === null || value === undefined || value === '') return undefined;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

/**
 * Raise or amend an overtime claim.
 *
 * THERE ARE TWO WAYS TO RAISE ONE and they are not interchangeable, so the form
 * asks which before anything else:
 *
 * - **From an attendance row** — the accurate one. The date and the minutes come
 *   straight off that row's measured overtime, so neither is typed. Offer this
 *   wherever attendance shows overtime.
 * - **By hand** — for overtime agreed in advance, where the times are stated and
 *   the minutes derived from them (running past midnight, as a shift does).
 *
 * `amount` IS NOT ON THIS FORM. It is frozen at approval from the hourly rate,
 * and a client that could set it could price its own overtime. `hourlyRate` is
 * offered because supplying it is the documented way to get an amount for a
 * monthly-salaried employee — the API will not derive one from a monthly salary,
 * since that needs a policy nobody has agreed.
 *
 * Editable only while pending: a decided claim's money may already be booked.
 */
@Component({
  selector: 'app-overtime-form-modal',
  templateUrl: './overtime-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Timepicker,
    Select,
    Option,
    Selection,
    Alert,
  ],
  providers: [
    provideFormStore<OvertimeRow | null, OvertimeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          employeeId: fb.control<ObjectId | null>(null, Validators.required),
          fromAttendance: fb.control(false),
          attendanceId: fb.control(''),
          date: fb.control(''),
          startTime: fb.control(''),
          endTime: fb.control(''),
          minutes: fb.control<number | string>(''),
          rate: fb.control<number | string>(1.5),
          hourlyRate: fb.control<number | string>(''),
          reason: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<OvertimeModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(OvertimeApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              fromAttendance: !!row.attendanceId,
              attendanceId: row.attendanceId ?? '',
              date: (row.date ?? '').slice(0, 10),
              startTime: row.startTime ?? '',
              endTime: row.endTime ?? '',
              minutes: row.minutes ?? '',
              rate: row.rate ?? 1.5,
              hourlyRate: row.hourlyRate ?? '',
              reason: row.reason ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              employeeId: null,
              fromAttendance: false,
              attendanceId: '',
              date: '',
              startTime: '',
              endTime: '',
              minutes: '',
              // The common premium, and the API's own example.
              rate: 1.5,
              hourlyRate: '',
              reason: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as OvertimeFormValue;
        const api = inject(OvertimeApi);

        const shared = {
          rate: num(v.rate),
          hourlyRate: num(v.hourlyRate),
          reason: text(v.reason),
          notes: text(v.notes),
        };

        if (v.id) {
          // `attendanceId` cannot be changed, so an edit never re-points the
          // claim at a different day's measurement.
          return api.update(v.id, {
            ...shared,
            date: text(v.date).slice(0, 10) || undefined,
            startTime: text(v.startTime) || undefined,
            endTime: text(v.endTime) || undefined,
            minutes: num(v.minutes),
          });
        }

        const body: OvertimePayload = {
          employeeId: v.employeeId as ObjectId,
          ...shared,
        };

        if (v.fromAttendance) {
          // Date and minutes come off the attendance row — sending our own would
          // be stating a measurement the server already has.
          body.attendanceId = text(v.attendanceId);
        } else {
          body.date = text(v.date).slice(0, 10);
          const start = text(v.startTime);
          const end = text(v.endTime);
          if (start) body.startTime = start;
          if (end) body.endTime = end;
          // Minutes are derived from the two times; sent directly only when the
          // claim is stated as a duration instead.
          if (!start || !end) body.minutes = num(v.minutes);
        }

        return api.create(body);
      },
      successToastKey: 'factory.overtime.saved',
      embedded: true,
    }),
  ],
})
export class OvertimeFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<OvertimeRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<OvertimeModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Whose claim it is, and which measurement it rests on, are both fixed.
    if (!this.isNew) {
      this.form.get('employeeId')?.disable();
      this.form.get('fromAttendance')?.disable();
      this.form.get('attendanceId')?.disable();
    }

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
