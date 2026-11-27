import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  InjectionToken,
  WritableSignal,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, tap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/lis.models';
import { MoneyPipe } from '../../../shared/money/money.pipe';
import { SupplierRef, supplierOf } from '../../suppliers/data-access/suppliers.models';
import { expenseDay, localDay, refId } from '../data-access/accounting.models';
import { SupplierBillsApi } from './data-access/supplier-bills.api';
import { CurrentBranchService } from '../../../core/branch/current-branch.service';
import { SupplierBillPayload, SupplierBillRow } from './data-access/supplier-bills.models';

export interface SupplierBillModalData {
  /** `new`, or the id of the bill to edit. */
  value: string;
  /** A new bill opened from a supplier's page starts on that supplier. */
  supplier?: SupplierRef;
}

type BillFormValue = {
  id: ObjectId | null;
  supplier: ObjectId | null;
  billDate: string;
  dueDate: string;
  reference: string;
  category: ObjectId | null;
  branch: ObjectId | null;
  amount: number | null;
  notes: string;
  code: string;
};

/** The bill behind the form — FormStore exposes the form, not the record. */
interface BillHolder {
  /** The bill's own supplier, populated whatever its state (or the seeded one). */
  supplier: WritableSignal<SupplierRef | null>;
  /** What has been paid on it — the floor for its amount, and the lock on its supplier. */
  paid: WritableSignal<number>;
}

const BILL_HOLDER = new InjectionToken<BillHolder>('BILL_HOLDER');

/**
 * Record / edit what the laboratory owes a supplier (API guide §6.5.2).
 *
 * The bill is the DEBT: no money moves when it is saved, and it does not reach
 * the daily closing. Its payments do — they are recorded from the bill.
 *
 * Two rules the server keeps and the form shows first: once anything is paid,
 * the supplier is fixed (the payments paid THAT supplier), and the amount may
 * not go below what was paid. Days are `yyyy-MM-dd`, the shape the picker
 * emits; an emptied due date goes out as `''`, the value that clears it.
 */
@Component({
  selector: 'app-supplier-bill-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option, Datepicker, Alert, MoneyPipe],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.supplierBills.add') : t('lis.supplierBills.edit')" size="md" variant="top">
        <sa-alert color="neutral" class="mb-4">{{ t('lis.supplierBills.formHint') }}</sa-alert>

        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          @if (supplierLocked()) {
            <!-- Paid on already: those payments went to this supplier. -->
            <p class="text-sm text-ink-secondary sm:col-span-2" data-bill-supplier-locked>
              {{ t('lis.supplierBills.fields.supplier') }}:
              <span class="font-medium text-ink">{{ holder.supplier()?.name }}</span>
              <span class="block text-xs">{{ t('lis.supplierBills.supplierLocked') }}</span>
            </p>
          } @else {
            <sa-select #suppliers api="suppliers" formControlName="supplier" [required]="true" [show_search]="true"
              [server_search]="true" class="sm:col-span-2" [label]="t('lis.supplierBills.fields.supplier')"
              data-bill-supplier>
              @if (holder.supplier(); as own) {
                <sa-option [value]="own._id" [label]="own.name" [hint]="own.code"></sa-option>
              }
              @for (option of suppliers.data(); track option._id) {
                @if (option._id !== holder.supplier()?._id) {
                  <sa-option [value]="option._id" [label]="option.label" [hint]="option.code"></sa-option>
                }
              }
            </sa-select>
          }

          <sa-datepicker formControlName="billDate" [range]="false" [required]="true"
            [label]="t('lis.supplierBills.fields.billDate')"></sa-datepicker>
          <sa-datepicker formControlName="dueDate" [range]="false" [can_clear]="true"
            [label]="t('lis.supplierBills.fields.dueDate')"></sa-datepicker>

          <sa-control type="number" formControlName="amount" [required]="true" [min]="0"
            [label]="t('lis.supplierBills.fields.amount')"
            [hint]="holder.paid() ? t('lis.supplierBills.paidSoFar', { amount: (holder.paid() | money) }) : ''"
            data-bill-amount></sa-control>
          <sa-control formControlName="reference" [label]="t('lis.supplierBills.fields.reference')"
            [hint]="t('lis.supplierBills.referenceHint')"></sa-control>

          <sa-select #categories api="expense-categories" formControlName="category" [required]="true" [show_search]="true"
            [label]="t('lis.supplierBills.fields.category')" [hint]="t('lis.supplierBills.categoryHint')">
            @for (option of categories.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>
          <sa-select #branches api="branches" formControlName="branch" [label]="t('lis.expenses.fields.branch')">
            <sa-option value="" [label]="t('lis.expenses.wholeLab')"></sa-option>
            @for (option of branches.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>

          <sa-control type="textarea" [rows]="2" formControlName="notes" class="sm:col-span-2"
            [label]="t('lis.supplierBills.fields.notes')"></sa-control>
          <sa-control formControlName="code" [label]="t('lis.supplierBills.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    { provide: BILL_HOLDER, useFactory: (): BillHolder => ({ supplier: signal(null), paid: signal(0) }) },
    provideFormStore<Partial<SupplierBillRow> | null, SupplierBillRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          supplier: fb.control<ObjectId | null>(null, Validators.required),
          billDate: fb.control(localDay(), Validators.required),
          dueDate: fb.control(''),
          reference: fb.control(''),
          category: fb.control<ObjectId | null>(null, Validators.required),
          // This device's branch; an edit loads the bill's own over it.
          branch: fb.control<ObjectId | null>(inject(CurrentBranchService).id()),
          amount: fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
          notes: fb.control(''),
          code: fb.control(''),
        });
      },
      load: () => {
        const data = inject<SupplierBillModalData>(DIALOG_DATA);
        const holder = inject(BILL_HOLDER);
        if (data.value === 'new') {
          holder.supplier.set(data.supplier ?? null);
          return of(data.supplier ? { supplier: data.supplier } : null);
        }
        return inject(SupplierBillsApi)
          .get(data.value)
          .pipe(
            tap((row) => {
              holder.supplier.set(supplierOf(row?.supplier as SupplierRef));
              holder.paid.set(row?.paidAmount ?? 0);
            }),
          );
      },
      toForm: (row) => billToForm(row),
      submit: (value) => {
        const v = value as BillFormValue;
        const api = inject(SupplierBillsApi);
        const body = billPayload(v);
        return v.id ? api.update(v.id, body) : api.create(body as SupplierBillPayload);
      },
      successToastKey: 'lis.supplierBills.saved',
      embedded: true,
    }),
  ],
})
export class SupplierBillFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Partial<SupplierBillRow> | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<SupplierBillModalData>(DIALOG_DATA).value === 'new';
  protected readonly holder = inject(BILL_HOLDER);

  /** Paid on already: the supplier is shown, not offered. */
  protected readonly supplierLocked = computed(() => this.holder.paid() > 0);

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((saved) => this.dialogRef.close(saved));
  }
}

function billToForm(row: Partial<SupplierBillRow> | null): BillFormValue {
  return {
    id: row?._id ?? null,
    supplier: refId(row?.supplier as SupplierRef),
    billDate: row?.billDate ? expenseDay(row.billDate) : localDay(),
    dueDate: row?.dueDate ? expenseDay(row.dueDate) : '',
    reference: row?.reference ?? '',
    category: refId(row?.category),
    branch: refId(row?.branch),
    amount: row?.amount ?? null,
    notes: row?.notes ?? '',
    code: row?.code ?? '',
  };
}

/**
 * The body for both writes. Emptied text and an emptied due date go out as
 * `''` — the value that clears them (the API drops a `null` as "not sent").
 */
export function billPayload(v: BillFormValue): Partial<SupplierBillPayload> {
  const code = v.code.trim();
  return {
    ...(v.supplier ? { supplier: v.supplier } : {}),
    billDate: expenseDay(v.billDate),
    dueDate: v.dueDate ? expenseDay(v.dueDate) : '',
    reference: v.reference.trim(),
    category: v.category!,
    branch: v.branch || null,
    amount: Number(v.amount),
    notes: v.notes.trim(),
    ...(code ? { code } : {}),
  };
}
