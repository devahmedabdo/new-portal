import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { PayrollInputsApi } from '../data-access/hr.api';
import {
  PayrollInputPayload,
  PayrollInputRow,
  PayrollInputType,
  PayrollInputTypeInfo,
} from '../data-access/hr.models';
import { currentPeriod } from './payroll-inputs-page';

interface InputModalData {
  value: string;
}

interface InputFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  period: string;
  type: PayrollInputType | '';
  amount: number | string;
  reason: string;
  reference: string;
  notes: string;
}

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

/**
 * One line of pay adjustment for one employee, for one month.
 *
 * THE AMOUNT IS ALWAYS POSITIVE and the form says so, because the temptation is
 * to type −500 for a deduction. The sign is carried by `direction`, which the
 * server derives from the type; a negative amount is refused outright rather
 * than quietly becoming an earning.
 *
 * `direction` is therefore not a field. The type mapping comes from the API so
 * the form never hardcodes it, and the chosen type's direction is shown back as
 * confirmation of what this line will do to the payslip.
 *
 * A TERMINATED EMPLOYEE CAN STILL BE BOOKED. The month someone leaves is exactly
 * the month with a final settlement, an unreturned advance and a leaving bonus
 * on it, so the picker is not filtered to current staff.
 */
@Component({
  selector: 'app-payroll-input-form-modal',
  templateUrl: './payroll-input-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Select,
    Option,
    Alert,
  ],
  providers: [
    provideFormStore<PayrollInputRow | null, PayrollInputRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          employeeId: fb.control<ObjectId | null>(null, Validators.required),
          period: fb.control(currentPeriod(), Validators.required),
          type: fb.control<PayrollInputType | ''>('', Validators.required),
          amount: fb.control<number | string>('', Validators.required),
          reason: fb.control(''),
          reference: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<InputModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PayrollInputsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              period: row.period,
              type: row.type,
              amount: row.amount,
              reason: row.reason ?? '',
              reference: row.reference ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              employeeId: null,
              period: currentPeriod(),
              type: '' as PayrollInputType | '',
              amount: '',
              reason: '',
              reference: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as InputFormValue;
        const api = inject(PayrollInputsApi);

        const body: PayrollInputPayload = {
          employeeId: v.employeeId as ObjectId,
          period: v.period.trim(),
          type: v.type as PayrollInputType,
          // Always positive — the server refuses anything else, and the sign is
          // the type's business, not the number's.
          amount: Math.abs(money(v.amount)),
          reason: v.reason?.trim() ?? '',
          reference: v.reference?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
        };

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.payrollInputs.saved',
      embedded: true,
    }),
  ],
})
export class PayrollInputFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    PayrollInputRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<InputModalData>(DIALOG_DATA).value === 'new';

  protected readonly types = signal<PayrollInputTypeInfo[]>([]);
  protected readonly chosenType = signal<PayrollInputType | ''>('');

  /** What the chosen type will do to the payslip — earning or deduction. */
  protected readonly direction = computed(
    () => this.types().find((info) => info.type === this.chosenType())?.direction ?? null,
  );

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    inject(PayrollInputsApi)
      .types()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((types) => this.types.set(types));

    this.chosenType.set((this.form.get('type')?.value as PayrollInputType) ?? '');
    this.form
      .get('type')
      ?.valueChanges.pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((type) => this.chosenType.set((type as PayrollInputType) ?? ''));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
