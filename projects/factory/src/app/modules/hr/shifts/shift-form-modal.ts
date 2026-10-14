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
import { Alert, Option, SaControl, Select, StatusChanger, Timepicker } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ShiftsApi } from '../data-access/hr.api';
import { ShiftPayload, ShiftRow } from '../data-access/hr.models';

interface ShiftModalData {
  value: string;
}

interface ShiftFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  startTime: string;
  endTime: string;
  breakMinutes: number | string;
  graceInMinutes: number | string;
  graceOutMinutes: number | string;
  weekendDays: number[];
  notes: string;
  isActive: boolean;
}

/** Blank numeric input yields `''` or `null`; these three default to 0, not blank. */
function minutes(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/** `HH:mm` → minutes past midnight, or null if it is not a complete time. */
function atMinute(time: unknown): number | null {
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(time ?? ''));
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

/**
 * The gross span in minutes, midnight crossing included.
 *
 * `23:00 → 07:00` is eight hours, not minus sixteen: a shift is a time-of-day
 * pattern, so an end earlier than the start means it lands on the next day.
 */
function grossSpan(start: number, end: number): number {
  const span = end - start;
  return span > 0 ? span : span + 24 * 60;
}

/**
 * The two refusals the server makes across fields, checked here so they surface
 * as the form is filled rather than as a 422 after Save.
 *
 * Equal times are ambiguous between a zero-length shift and a 24-hour one, and
 * a break at least as long as the shift would leave it owing zero or negative
 * hours — which is the number attendance scores overtime against.
 */
function shiftTimesValidator(group: AbstractControl): ValidationErrors | null {
  const start = atMinute(group.get('startTime')?.value);
  const end = atMinute(group.get('endTime')?.value);
  if (start === null || end === null) return null;

  if (start === end) return { invalidShiftTimes: true };

  const breakMinutes = minutes(group.get('breakMinutes')?.value);
  if (breakMinutes >= grossSpan(start, end)) return { breakTooLong: true };

  return null;
}

/**
 * Create or edit a shift.
 *
 * Times are `HH:mm` strings, 24-hour and zero-padded — NOT timestamps. A shift
 * is a time-of-day pattern, so `"07:00"` is the answer for every day it is
 * worked; attendance combines the pattern with its own date to get real
 * instants. Note the timepicker is pinned to `HH:mm`: its default format is
 * `hh:mm`, which is 12-hour, and would send 23:00 as "11:00".
 *
 * `crossesMidnight` and `durationMinutes` are absent from the form on purpose.
 * The server derives both from the times and strips them from the payload, so
 * offering them would be offering fields that do nothing.
 *
 * EDITING HOURS DOES NOT RESCORE THE PAST. Each attendance row keeps a snapshot
 * of the shift it was scored against, so correcting the night shift today
 * cannot retroactively make last month's crew late.
 */
@Component({
  selector: 'app-shift-form-modal',
  templateUrl: './shift-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Timepicker,
    Select,
    Option,
    Alert,
    StatusChanger,
  ],
  providers: [
    provideFormStore<ShiftRow | null, ShiftRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            code: fb.control(''),
            name: fb.group({
              ar: fb.control('', Validators.required),
              en: fb.control('', Validators.required),
            }),
            startTime: fb.control('', Validators.required),
            endTime: fb.control('', Validators.required),
            breakMinutes: fb.control<number | string>(0),
            graceInMinutes: fb.control<number | string>(0),
            graceOutMinutes: fb.control<number | string>(0),
            weekendDays: fb.control<number[]>([]),
            notes: fb.control(''),
            isActive: fb.control(true),
          },
          { validators: shiftTimesValidator },
        );
      },
      load: () => {
        const { value } = inject<ShiftModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ShiftsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              startTime: row.startTime,
              endTime: row.endTime,
              breakMinutes: row.breakMinutes ?? 0,
              graceInMinutes: row.graceInMinutes ?? 0,
              graceOutMinutes: row.graceOutMinutes ?? 0,
              weekendDays: row.weekendDays ?? [],
              notes: row.notes ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              startTime: '',
              endTime: '',
              breakMinutes: 0,
              graceInMinutes: 0,
              graceOutMinutes: 0,
              // Empty on purpose: a continuous mill runs every day, and a
              // guessed weekend would mark real working days as days off.
              weekendDays: [],
              notes: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as ShiftFormValue;
        const api = inject(ShiftsApi);

        const body: ShiftPayload = {
          name: v.name,
          startTime: v.startTime,
          endTime: v.endTime,
          breakMinutes: minutes(v.breakMinutes),
          graceInMinutes: minutes(v.graceInMinutes),
          graceOutMinutes: minutes(v.graceOutMinutes),
          weekendDays: (v.weekendDays ?? []).map(Number),
          notes: v.notes?.trim() ?? '',
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.shifts.saved',
      embedded: true,
    }),
  ],
})
export class ShiftFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<ShiftRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ShiftModalData>(DIALOG_DATA).value === 'new';

  /** Sunday-first, matching the JS day numbers the API stores. */
  protected readonly weekdays = [0, 1, 2, 3, 4, 5, 6];

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
