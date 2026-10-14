import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { LeaveBalancesApi } from '../data-access/hr.api';
import { LeaveBalancePayload, LeaveBalanceRow } from '../data-access/hr.models';

interface BalanceModalData {
  value: string;
}

interface BalanceFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  leaveTypeId: ObjectId | null;
  year: number | string;
  entitledDays: number | string;
  notes: string;
}

function num(value: unknown, fallback = 0): number {
  if (value === null || value === undefined || value === '') return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : fallback;
}

/**
 * Open or adjust one balance.
 *
 * This is the ONE-OFF case that `open-year` does not cover — a mid-year hire on
 * a negotiated entitlement. The normal way to set somebody up for a year is the
 * year-opener, which seeds every balance-tracking type at once.
 *
 * ONLY `entitledDays` AND `notes` ARE EDITABLE. Used, pending and remaining days
 * are derived from the leave requests, and the API accepts nothing else on a
 * PATCH: a hand-edited `usedDays` would be a number that disagrees with the
 * requests it is meant to summarise. Entitlement is the one figure a human
 * genuinely grants.
 *
 * Employee, type and year are therefore fixed once the row exists — together
 * they are its unique key, and changing one would be opening a different
 * balance, not editing this one.
 */
@Component({
  selector: 'app-leave-balance-form-modal',
  templateUrl: './leave-balance-form-modal.html',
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
    provideFormStore<LeaveBalanceRow | null, LeaveBalanceRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          employeeId: fb.control<ObjectId | null>(null, Validators.required),
          leaveTypeId: fb.control<ObjectId | null>(null, Validators.required),
          year: fb.control<number | string>(new Date().getFullYear(), Validators.required),
          entitledDays: fb.control<number | string>(0, Validators.required),
          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<BalanceModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(LeaveBalancesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              leaveTypeId: row.leaveTypeId,
              year: row.year,
              entitledDays: row.entitledDays,
              notes: row.notes ?? '',
            }
          : {
              id: null,
              employeeId: null,
              leaveTypeId: null,
              year: new Date().getFullYear(),
              entitledDays: 0,
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as BalanceFormValue;
        const api = inject(LeaveBalancesApi);

        // The API refuses anything else on an update — see the class note.
        if (v.id) {
          return api.update(v.id, {
            entitledDays: num(v.entitledDays),
            notes: v.notes?.trim() ?? '',
          });
        }

        const body: LeaveBalancePayload = {
          employeeId: v.employeeId as ObjectId,
          leaveTypeId: v.leaveTypeId as ObjectId,
          year: num(v.year, new Date().getFullYear()),
          entitledDays: num(v.entitledDays),
          notes: v.notes?.trim() ?? '',
        };
        return api.create(body);
      },
      successToastKey: 'factory.leaveBalances.saved',
      embedded: true,
    }),
  ],
})
export class LeaveBalanceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    LeaveBalanceRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<BalanceModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    // The three together are the row's unique key — see the class note.
    if (!this.isNew) {
      this.form.get('employeeId')?.disable();
      this.form.get('leaveTypeId')?.disable();
      this.form.get('year')?.disable();
    }

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
