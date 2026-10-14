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
import { Alert, Datepicker, Option, SaControl, Select, Selection } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { DeductionsApi } from '../data-access/hr.api';
import { DeductionKind, DeductionPayload, DeductionRow } from '../data-access/hr.models';

interface DeductionModalData {
  value: string;
}

interface DeductionFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  kind: DeductionKind;
  amount: number | string;
  date: string;
  startPeriod: string;
  endPeriod: string;
  recurring: boolean;
  reason: string;
  notes: string;
}

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? Math.abs(parsed) : 0;
}

/**
 * Periods are `YYYY-MM` strings, which sort correctly — so the window can be
 * checked with a plain comparison, exactly as the server does it.
 */
function windowValidator(group: AbstractControl): ValidationErrors | null {
  if (!group.get('recurring')?.value) return null;
  const start = String(group.get('startPeriod')?.value ?? '').trim();
  const end = String(group.get('endPeriod')?.value ?? '').trim();
  if (!start || !end) return null;
  return end < start ? { endBeforeStart: true } : null;
}

/**
 * A standing deduction: money withheld once, or every month until told to stop.
 *
 * `recurring` DECIDES WHAT THE PERIODS MEAN, so the form only asks for an end
 * once it is on. A one-off is charged in `startPeriod` and nowhere else; a
 * recurring one runs from there through `endPeriod` inclusive, or forever when
 * there is no end.
 *
 * THERE IS DELIBERATELY NO "NUMBER OF OCCURRENCES". Something recovered over a
 * fixed count with a running balance is an advance, which already has that
 * schedule and the arithmetic to go with it — offering it here would be a second
 * half-built version of the same idea.
 *
 * The amount is always positive: the sign is in this being a deduction at all,
 * the same rule payroll inputs follow.
 */
@Component({
  selector: 'app-deduction-form-modal',
  templateUrl: './deduction-form-modal.html',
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
    Selection,
    Alert,
  ],
  providers: [
    provideFormStore<DeductionRow | null, DeductionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            employeeId: fb.control<ObjectId | null>(null, Validators.required),
            kind: fb.control<DeductionKind>('other'),
            amount: fb.control<number | string>('', Validators.required),
            date: fb.control('', Validators.required),
            startPeriod: fb.control(''),
            endPeriod: fb.control(''),
            recurring: fb.control(false),
            reason: fb.control(''),
            notes: fb.control(''),
          },
          { validators: windowValidator },
        );
      },
      load: () => {
        const { value } = inject<DeductionModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DeductionsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              kind: row.kind,
              amount: row.amount,
              date: (row.date ?? '').slice(0, 10),
              startPeriod: row.startPeriod,
              endPeriod: row.endPeriod ?? '',
              recurring: row.recurring,
              reason: row.reason ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              employeeId: null,
              kind: 'other' as DeductionKind,
              amount: '',
              date: '',
              // Empty means the month of `date`, which the server fills in.
              startPeriod: '',
              endPeriod: '',
              recurring: false,
              reason: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as DeductionFormValue;
        const api = inject(DeductionsApi);

        const body: DeductionPayload = {
          employeeId: v.employeeId as ObjectId,
          kind: v.kind,
          amount: money(v.amount),
          date: v.date.trim().slice(0, 10),
          recurring: v.recurring,
          reason: v.reason?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
        };

        const start = v.startPeriod?.trim();
        if (start) body.startPeriod = start;

        // An end only means anything on a recurring deduction; null clears one
        // that was set before the switch was turned off.
        const end = v.endPeriod?.trim();
        body.endPeriod = v.recurring && end ? end : null;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.deductions.saved',
      embedded: true,
    }),
  ],
})
export class DeductionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<DeductionRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<DeductionModalData>(DIALOG_DATA).value === 'new';
  protected readonly kinds: DeductionKind[] = [
    'penalty',
    'recovery',
    'social_insurance',
    'subscription',
    'garnishment',
    'other',
  ];

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // Whose deduction it is cannot change.
    if (!this.isNew) this.form.get('employeeId')?.disable();

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
