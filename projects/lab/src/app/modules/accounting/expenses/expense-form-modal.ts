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
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { map, of, startWith, tap } from 'rxjs';
import { PermissionsService } from '@space/core-permissions';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { EXPENSE_METHODS, ExpenseMethod } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  SupplierRef,
  supplierNameKey,
  supplierOf,
  supplierState,
} from '../../suppliers/data-access/suppliers.models';
import { ExpensesApi } from '../data-access/accounting.api';
import { CurrentBranchService } from '../../../core/branch/current-branch.service';
import {
  ExpensePayload,
  ExpenseRow,
  expenseDay,
  localDay,
  refId,
} from '../data-access/accounting.models';

export interface ExpenseModalData {
  /** `new`, or the id of the expense to edit. */
  value: string;
  /** A new expense opened from a supplier's page starts linked to that supplier. */
  supplier?: SupplierRef;
}

/** A type alias, not an interface: `toForm` returns a `Record<string, unknown>`. */
type ExpenseFormValue = {
  id: ObjectId | null;
  category: ObjectId | null;
  amount: number | null;
  method: ExpenseMethod;
  expenseDate: string;
  branch: ObjectId | null;
  supplier: ObjectId | null;
  payee: string;
  reference: string;
  notes: string;
  code: string;
};

/**
 * The supplier the form opened on.
 *
 * `FormStore` exposes the form, not the record, and the `load` factory runs in
 * the provider — so the populated supplier it reads off the expense is handed
 * over on this holder, provided per modal (a root token would carry one
 * dialog's supplier into the next).
 */
interface ExpenseSupplierHolder {
  /**
   * The expense's own supplier, populated whatever its state — or, on a new
   * expense opened from a supplier's page, that supplier.
   */
  opened: WritableSignal<SupplierRef | null>;
  /** `opened` is what the STORED expense names: the "previous supplier" of the payee rule. */
  stored: WritableSignal<boolean>;
  /**
   * The supplier bill this expense pays, when it is a payment. Its supplier is
   * the bill's and the server refuses a change, so the picker gives way to the
   * name, and `supplier` is not sent at all.
   */
  bill: WritableSignal<{ code: string } | null>;
}

const EXPENSE_SUPPLIER = new InjectionToken<ExpenseSupplierHolder>('EXPENSE_SUPPLIER');

/**
 * The payee the server will WRITE, or null when it will keep the one sent.
 *
 * Only a preview for the hint under the field — the server decides. It is the
 * backend's `payeeSnapshot()` (`expenses/expense-payee.ts`) rule for rule, with
 * names matched by the same `supplierNameKey()`, so the hint cannot promise
 * something the save will not do:
 *
 *  1. no supplier after the save: nothing to snapshot;
 *  2. an empty payee becomes the supplier's name;
 *  3. when the supplier CHANGED, a payee still reading the previous supplier's
 *     name follows the link;
 *  4. anything else was typed, and stays.
 */
export function payeePreview(payee: string, previous: string | null, next: string | null): string | null {
  if (!next?.trim()) return null;
  if (!payee.trim()) return next;
  const changed = !!previous?.trim() && supplierNameKey(previous) !== supplierNameKey(next);
  if (changed && supplierNameKey(payee) === supplierNameKey(previous!)) return next;
  return null;
}

/**
 * Record / edit an expense (API guide section 6.5).
 *
 * The date is the business day the money left, and the one the daily closing
 * counts it under. Once that day is closed the server refuses every change to
 * the expense — and says so under the date, where FormStore puts the 422.
 *
 * The picker holds the day as `yyyy-MM-dd`, seeded in that same shape (never
 * `toISOString()`), so the form can always load what it would itself save.
 *
 * **The supplier** comes from the directory's lookup, which offers live,
 * ACTIVE suppliers only. An expense that already names one retired or deleted
 * since would render a blank picker, so the expense's own populated supplier is
 * always an option of its own — sending it back is always accepted. The picker
 * needs `suppliers:view` (its lookup answers 403 without it); lacking that, it
 * is hidden and `supplier` is not sent at all, which leaves the link alone.
 *
 * **Emptied fields go out as `''`** — the API drops a `null` from the body as
 * "not sent", so a `null` would keep the old value. `branch` is the exception:
 * the API validates it as an id and has no empty value for it.
 */
@Component({
  selector: 'app-expense-form-modal',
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
    Datepicker,
    Alert,
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.expenses.add') : t('lis.expenses.edit')"
        size="md" variant="top">
        <sa-alert color="neutral" class="mb-4">{{ t('lis.expenses.closedDayHint') }}</sa-alert>

        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-select #categories api="expense-categories" formControlName="category" [required]="true"
            [show_search]="true" class="sm:col-span-2" [label]="t('lis.expenses.fields.category')">
            @for (option of categories.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>

          <sa-control type="number" formControlName="amount" [required]="true" [min]="0"
            [label]="t('lis.expenses.fields.amount')"></sa-control>

          <sa-select formControlName="method" [required]="true" [label]="t('lis.expenses.fields.method')">
            @for (method of methods; track method) {
              <sa-option [value]="method" [label]="t('lis.paymentMethod.' + method)"></sa-option>
            }
          </sa-select>

          <sa-datepicker formControlName="expenseDate" [range]="false"
            [label]="t('lis.expenses.fields.date')"></sa-datepicker>

          <sa-select #branches api="branches" formControlName="branch" [label]="t('lis.expenses.fields.branch')">
            <sa-option value="" [label]="t('lis.expenses.wholeLab')"></sa-option>
            @for (option of branches.data(); track option._id) {
              <sa-option [value]="option._id" [label]="option.label"></sa-option>
            }
          </sa-select>

          @if (bill(); as paying) {
            <!-- A bill's payment: the supplier is the bill's, and the amount must still fit the bill. -->
            <sa-alert color="primary" class="sm:col-span-2" data-expense-bill>
              {{ t('lis.expenses.paysBill', { code: paying.code }) }}
              @if (opened(); as own) {
                <span class="block font-medium">{{ own.name }}</span>
              }
            </sa-alert>
          } @else if (canPickSupplier) {
            <div class="grid gap-1 sm:col-span-2" data-supplier-field>
              <sa-select #suppliers api="suppliers" formControlName="supplier" [show_search]="true"
                [server_search]="true" [can_clear]="true" [placeholder]="t('lis.expenses.noSupplier')"
                [label]="t('lis.expenses.fields.supplier')">
                <!--
                  The expense's own supplier first, whatever its state: the lookup
                  offers active suppliers only, so a retired or deleted one would
                  otherwise leave the picker blank on an edit.
                -->
                @if (opened(); as own) {
                  <sa-option [value]="own._id" [label]="optionLabel(own, t)" [hint]="own.code"></sa-option>
                }
                @for (option of suppliers.data(); track option._id) {
                  @if (option._id !== opened()?._id) {
                    <sa-option [value]="option._id" [label]="option.label" [hint]="option.code"></sa-option>
                  }
                }
              </sa-select>
              @if (retiredPick(); as state) {
                <p class="text-xs text-warning-700 dark:text-warning-400" data-supplier-retired>
                  {{ t('lis.expenses.supplierNoLongerOffered.' + state) }}
                </p>
              }
            </div>
          } @else if (opened(); as own) {
            <!-- No supplier permission: the link is shown, and left alone on save. -->
            <p class="text-sm text-ink-secondary sm:col-span-2" data-supplier-readonly>
              {{ t('lis.expenses.fields.supplier') }}: <span class="text-ink">{{ own.name }}</span>
            </p>
          }

          <div class="grid gap-1">
            <sa-control formControlName="payee" [label]="t('lis.expenses.fields.payee')"
              [placeholder]="value().payee.trim() ? '' : (supplierName() ?? '')"></sa-control>
            @if (payeeHint(); as hint) {
              <p class="text-xs text-ink-secondary" data-payee-hint>{{ t(hint.key, { name: hint.name }) }}</p>
            }
          </div>

          <sa-control formControlName="reference" [label]="t('lis.expenses.fields.reference')"></sa-control>

          <sa-control type="textarea" [rows]="2" formControlName="notes" class="sm:col-span-2"
            [label]="t('lis.expenses.fields.notes')"></sa-control>

          <sa-control formControlName="code" [label]="t('lis.expenses.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    {
      provide: EXPENSE_SUPPLIER,
      useFactory: (): ExpenseSupplierHolder => ({ opened: signal(null), stored: signal(false), bill: signal(null) }),
    },
    provideFormStore<Partial<ExpenseRow> | null, ExpenseRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          category: fb.control<ObjectId | null>(null, Validators.required),
          amount: fb.control<number | null>(null, [Validators.required, Validators.min(0.01)]),
          method: fb.control<ExpenseMethod>('cash', Validators.required),
          expenseDate: fb.control(localDay(), Validators.required),
          // This device's branch; an edit loads the expense's own over it.
          branch: fb.control<ObjectId | null>(inject(CurrentBranchService).id()),
          supplier: fb.control<ObjectId | null>(null),
          payee: fb.control(''),
          reference: fb.control(''),
          notes: fb.control(''),
          // Optional: omitted, the backend generates `EXP-00001`.
          code: fb.control(''),
        });
      },
      load: () => {
        const data = inject<ExpenseModalData>(DIALOG_DATA);
        const holder = inject(EXPENSE_SUPPLIER);
        if (data.value === 'new') {
          // A supplier's page seeds the new expense with that supplier.
          holder.opened.set(data.supplier ?? null);
          holder.stored.set(false);
          return of(data.supplier ? { supplier: data.supplier } : null);
        }
        return inject(ExpensesApi)
          .get(data.value)
          .pipe(
            tap((row) => {
              holder.opened.set(supplierOf(row?.supplier));
              holder.stored.set(true);
              holder.bill.set(row?.bill && typeof row.bill === 'object' ? { code: row.bill.code } : null);
            }),
          );
      },
      toForm: (row) => expenseToForm(row),
      submit: (value) => {
        const v = value as ExpenseFormValue;
        const api = inject(ExpensesApi);
        // A bill's payment keeps the bill's supplier: not sent at all.
        const withSupplier = inject(PermissionsService).has(PERM.suppliersView) && !inject(EXPENSE_SUPPLIER).bill();
        const body = expensePayload(v, withSupplier);
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.expenses.saved',
      embedded: true,
    }),
  ],
})
export class ExpenseFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<Partial<ExpenseRow> | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<ExpenseModalData>(DIALOG_DATA).value === 'new';
  protected readonly methods = EXPENSE_METHODS;

  /** The lookup behind the picker answers 403 without it — hidden rather than broken. */
  protected readonly canPickSupplier = inject(PermissionsService).has(PERM.suppliersView);

  private readonly holder = inject(EXPENSE_SUPPLIER);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);
  private readonly supplierPicker = viewChild<Select>('suppliers');

  /** The supplier the form opened on (see the holder). */
  protected readonly opened = this.holder.opened;
  /** The bill this expense pays, when it is a payment. */
  protected readonly bill = this.holder.bill;

  /** The form's value as a signal, so the hints follow the fields. */
  protected readonly value = toSignal(
    this.form.valueChanges.pipe(
      startWith(null),
      map(() => this.form.getRawValue() as ExpenseFormValue),
    ),
    { initialValue: this.form.getRawValue() as ExpenseFormValue },
  );

  /** The name of the supplier the form now names — from the picked row, or the opened one. */
  protected readonly supplierName = computed<string | null>(() => {
    const id = this.value().supplier;
    if (!id) return null;
    const opened = this.opened();
    if (opened?._id === id) return opened.name;
    const row = this.supplierPicker()?.selectedData() as { _id?: string; name?: string; label?: string } | null;
    return row && row._id === id ? (row.name ?? row.label ?? null) : null;
  });

  /**
   * What the server will write into an empty payee — or into one that still
   * reads the previous supplier's name after the supplier changed. A display
   * hint only: the field itself is never written, so what is typed is sent.
   */
  protected readonly payeeHint = computed<{ key: string; name: string } | null>(() => {
    const { payee, supplier } = this.value();
    const next = this.supplierName();
    const stored = this.holder.stored() ? this.opened() : null;
    const previous = stored && stored._id !== supplier ? stored.name : null;
    const written = payeePreview(payee, previous, next);
    if (!written) return null;
    return {
      key: payee.trim() ? 'lis.expenses.payeeFollowsSupplier' : 'lis.expenses.payeeFromSupplier',
      name: written,
    };
  });

  /** The picked supplier is the opened one, retired or deleted since: kept here, offered nowhere else. */
  protected readonly retiredPick = computed<'inactive' | 'deleted' | null>(() => {
    const opened = this.opened();
    if (!opened || this.value().supplier !== opened._id) return null;
    const state = supplierState(opened);
    return state === 'active' ? null : state;
  });

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => this.dialogRef.close(saved));
  }

  /** The opened supplier's option, marked when it is no longer offered for new expenses. */
  protected optionLabel(supplier: SupplierRef, t: (key: string) => string): string {
    const state = supplierState(supplier);
    if (state === 'active') return supplier.name;
    return `${supplier.name} · ${t(state === 'deleted' ? 'lis.suppliers.state.deleted' : 'common.inactive')}`;
  }
}

/** A loaded (or seeded) expense as the form holds it. */
function expenseToForm(row: Partial<ExpenseRow> | null): ExpenseFormValue {
  return {
    id: row?._id ?? null,
    category: refId(row?.category),
    amount: row?.amount ?? null,
    method: row?.method ?? 'cash',
    expenseDate: row?.expenseDate ? expenseDay(row.expenseDate) : localDay(),
    branch: refId(row?.branch),
    supplier: refId(row?.supplier),
    payee: row?.payee ?? '',
    reference: row?.reference ?? '',
    notes: row?.notes ?? '',
    code: row?.code ?? '',
  };
}

/**
 * The body for both writes. Optional text goes out trimmed and, when empty, as
 * `''` — the value that clears it. The supplier is `''` when there is none
 * (unlinks on an edit, "none" on a create), and not sent at all when the
 * viewer cannot see the picker.
 */
function expensePayload(v: ExpenseFormValue, withSupplier: boolean): ExpensePayload {
  const code = v.code.trim();
  return {
    category: v.category!,
    amount: Number(v.amount),
    method: v.method,
    expenseDate: expenseDay(v.expenseDate),
    // The API validates it as an id and offers no empty value: `null` (ignored)
    // is all a cleared branch can send.
    branch: v.branch || null,
    ...(withSupplier ? { supplier: v.supplier || '' } : {}),
    payee: v.payee.trim(),
    reference: v.reference.trim(),
    notes: v.notes.trim(),
    ...(code ? { code } : {}),
  };
}
