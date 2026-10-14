import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { AdvancesApi } from '../data-access/hr.api';
import { AdvancePayload, AdvanceRow } from '../data-access/hr.models';

interface AdvanceModalData {
  value: string;
}

interface AdvanceFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  amount: number | string;
  date: string;
  installments: number | string;
  startPeriod: string;
  reason: string;
  notes: string;
}

function money(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) ? parsed : 0;
}

function count(value: unknown): number {
  const parsed = Number(value ?? 1);
  return Number.isFinite(parsed) && parsed >= 1 ? Math.trunc(parsed) : 1;
}

/** The `YYYY-MM` after the month a date falls in — the usual recovery start. */
function monthAfter(date: string): string {
  const parsed = new Date(date);
  if (Number.isNaN(parsed.getTime())) return '';
  const next = new Date(parsed.getFullYear(), parsed.getMonth() + 1, 1);
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}`;
}

/**
 * Give an advance and set how it comes back.
 *
 * SET `startPeriod` DELIBERATELY. An advance given on the 28th is usually
 * recovered from the FOLLOWING month, not the one about to be paid — but the
 * API's default is the month of `date`, so a late-month advance would otherwise
 * be taken straight back out. The form offers the following month as a
 * suggestion rather than silently applying either.
 *
 * TERMS FREEZE ONCE MONEY HAS BEEN TAKEN: amount, instalments and start period
 * are all refused from the first recovered instalment onward, because those
 * payslips are frozen and re-pricing the advance would leave the two
 * permanently disagreeing. Descriptive fields stay editable. To change the
 * terms, cancel this advance and raise a new one for what is left — which the
 * form says rather than letting somebody discover it from a 422.
 */
@Component({
  selector: 'app-advance-form-modal',
  templateUrl: './advance-form-modal.html',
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
    provideFormStore<AdvanceRow | null, AdvanceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          // Not shown: it is here so the form can tell whether the terms are
          // still open without a second read of the row.
          remainingAmount: fb.control<number | null>(null),
          employeeId: fb.control<ObjectId | null>(null, Validators.required),
          amount: fb.control<number | string>('', Validators.required),
          date: fb.control('', Validators.required),
          installments: fb.control<number | string>(1),
          startPeriod: fb.control(''),
          reason: fb.control(''),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<AdvanceModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(AdvancesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              remainingAmount: row.remainingAmount,
              employeeId: row.employeeId,
              amount: row.amount,
              date: (row.date ?? '').slice(0, 10),
              installments: row.installments,
              startPeriod: row.startPeriod,
              reason: row.reason ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              remainingAmount: null,
              employeeId: null,
              amount: '',
              date: '',
              installments: 1,
              startPeriod: '',
              reason: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as AdvanceFormValue;
        const api = inject(AdvancesApi);

        const body: AdvancePayload = {
          employeeId: v.employeeId as ObjectId,
          amount: money(v.amount),
          date: v.date.trim().slice(0, 10),
          installments: count(v.installments),
          reason: v.reason?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
        };
        const start = v.startPeriod?.trim();
        if (start) body.startPeriod = start;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.advances.saved',
      embedded: true,
    }),
  ],
})
export class AdvanceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<AdvanceRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<AdvanceModalData>(DIALOG_DATA).value === 'new';

  /** True once any instalment has been recovered — the terms are then frozen. */
  protected readonly locked = signal(false);

  /** The month after the given date — what the start period usually should be. */
  protected readonly suggestedStart = computed(() => monthAfter(this.dateValue()));

  private readonly dateValue = signal('');
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.sync();
    this.form.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.sync());

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }

  /**
   * Keep the suggestion and the term lock in step with the loaded row.
   *
   * Once an instalment has been recovered the API refuses amount, instalments
   * and start period, so those three are disabled rather than left to fail on
   * save.
   */
  private sync(): void {
    const raw = this.form.getRawValue() as { date?: string; amount?: unknown; remainingAmount?: number | null };
    this.dateValue.set(String(raw.date ?? ''));

    const remaining = raw.remainingAmount;
    const isLocked = remaining != null && remaining < money(raw.amount);
    if (isLocked === this.locked()) return;

    this.locked.set(isLocked);
    for (const name of ['amount', 'installments', 'startPeriod']) {
      const control = this.form.get(name);
      if (!control) continue;
      // `emitEvent: false` — this runs from valueChanges, and re-entering it
      // would loop.
      if (isLocked) control.disable({ emitEvent: false });
      else control.enable({ emitEvent: false });
    }
  }

  protected useSuggestedStart(): void {
    this.form.get('startPeriod')?.setValue(this.suggestedStart());
  }
}
