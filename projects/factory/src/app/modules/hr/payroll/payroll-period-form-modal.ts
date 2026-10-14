import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PayrollPeriodsApi } from '../data-access/hr.api';
import { AbsenceBasis, PayrollPeriodPayload, PayrollPeriodRow } from '../data-access/hr.models';

interface PeriodModalData {
  value: string;
}

interface PeriodFormValue {
  id: ObjectId | null;
  name: string;
  year: number | string;
  month: number | string;
  startDate: string;
  endDate: string;
  absenceDeductionBasis: AbsenceBasis;
  notes: string;
}

function num(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

/**
 * Open a payroll run for a month.
 *
 * ONE RUN PER MONTH, enforced by a unique index — and that is not a formality:
 * it is what lets a re-run replace its lines instead of a second period
 * double-charging every advance instalment. `year` and `month` therefore cannot
 * be changed once the period exists.
 *
 * `absenceDeductionBasis` HAS NO CORRECT DEFAULT, so the form makes it a
 * decision rather than a pre-filled field. "A day of pay" is the salary over 30
 * days in some countries and over the rostered days in others, and the
 * difference is real money on every payslip. It is frozen on the period, so a
 * past run keeps explaining its own numbers after the policy changes — which is
 * also why it is fixed here once a run exists.
 */
@Component({
  selector: 'app-payroll-period-form-modal',
  templateUrl: './payroll-period-form-modal.html',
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
    provideFormStore<PayrollPeriodRow | null, PayrollPeriodRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        const now = new Date();
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          year: fb.control<number | string>(now.getFullYear(), Validators.required),
          month: fb.control<number | string>(now.getMonth() + 1, Validators.required),
          startDate: fb.control(''),
          endDate: fb.control(''),
          absenceDeductionBasis: fb.control<AbsenceBasis>('none'),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<PeriodModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PayrollPeriodsApi).get(value);
      },
      toForm: (row) => {
        const now = new Date();
        return row
          ? {
              id: row._id,
              name: row.name,
              year: row.year,
              month: row.month,
              startDate: (row.startDate ?? '').slice(0, 10),
              endDate: (row.endDate ?? '').slice(0, 10),
              absenceDeductionBasis: row.absenceDeductionBasis,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              name: '',
              year: now.getFullYear(),
              month: now.getMonth() + 1,
              // Left empty: the server defaults them to the calendar month, and
              // typing the same thing twice is how they drift apart.
              startDate: '',
              endDate: '',
              absenceDeductionBasis: 'none' as AbsenceBasis,
              notes: '',
            };
      },
      submit: (value) => {
        const v = value as unknown as PeriodFormValue;
        const api = inject(PayrollPeriodsApi);
        const now = new Date();

        const body: PayrollPeriodPayload = {
          name: v.name.trim(),
          year: num(v.year, now.getFullYear()),
          month: num(v.month, now.getMonth() + 1),
          absenceDeductionBasis: v.absenceDeductionBasis,
          notes: v.notes?.trim() ?? '',
        };
        const start = v.startDate?.trim().slice(0, 10);
        const end = v.endDate?.trim().slice(0, 10);
        if (start) body.startDate = start;
        if (end) body.endDate = end;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.payrollPeriods.saved',
      embedded: true,
    }),
  ],
})
export class PayrollPeriodFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    PayrollPeriodRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PeriodModalData>(DIALOG_DATA).value === 'new';
  protected readonly months = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
  protected readonly bases: AbsenceBasis[] = ['none', 'calendar_30', 'working_days'];

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    if (!this.isNew) {
      // The month is the run's identity, and the basis is frozen so the run
      // keeps explaining its own numbers — see the class note.
      this.form.get('year')?.disable();
      this.form.get('month')?.disable();
      this.form.get('absenceDeductionBasis')?.disable();
    }

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
