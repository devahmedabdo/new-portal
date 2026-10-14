import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { SaControl, Selection } from '@space/ui';

import { ObjectId } from '../../core/models/lis.models';
import { SuppliersApi } from './data-access/suppliers.api';
import { SupplierPayload, SupplierRow } from './data-access/suppliers.models';

interface SupplierModalData {
  value: string;
}

/** A type alias, not an interface: `toForm` returns a `Record<string, unknown>`. */
type SupplierFormValue = {
  id: ObjectId | null;
  name: string;
  code: string;
  contactPerson: string;
  phone: string;
  email: string;
  taxNumber: string;
  commercialRegister: string;
  address: string;
  notes: string;
  isActive: boolean;
};

/** The server's own limits (`supplier.schema.ts`), mirrored — never tightened. */
const MAX = {
  name: 160,
  code: 30,
  contactPerson: 120,
  phone: 40,
  email: 200,
  taxNumber: 40,
  commercialRegister: 40,
  address: 300,
  notes: 1000,
} as const;

/**
 * Create / edit a supplier (backend `modules/accounting/suppliers/FRONTEND.md`).
 *
 * The server's 422s land on their own fields: a name or a VAT number a live
 * supplier already has (`exceptions.alreadyExists` at `name` / `taxNumber`), a
 * code any supplier ever had (at `code`), a malformed email (at `email`).
 *
 * **An emptied field is sent as `''`**: the API drops a `null` from the body as
 * "not sent", so a `null` would leave the old phone number in place while the
 * form showed it gone. A blank code is left out — generated on create, ignored
 * on an edit.
 *
 * Retiring (`isActive` off) keeps the supplier on every expense that names it;
 * it only stops the expense form offering it.
 */
@Component({
  selector: 'app-supplier-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Selection],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.suppliers.add') : t('lis.suppliers.edit')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="name" [required]="true" class="sm:col-span-2"
            [label]="t('lis.suppliers.fields.name')"></sa-control>

          <sa-control formControlName="code" [label]="t('lis.suppliers.fields.code')"
            [hint]="t('lis.common.codeGenerated')"></sa-control>
          <sa-control formControlName="contactPerson" [label]="t('lis.suppliers.fields.contactPerson')"></sa-control>

          <sa-control type="tel" formControlName="phone" [label]="t('lis.suppliers.fields.phone')"></sa-control>
          <sa-control type="email" formControlName="email" [label]="t('lis.suppliers.fields.email')"></sa-control>

          <sa-control formControlName="taxNumber" [label]="t('lis.suppliers.fields.taxNumber')"
            [hint]="t('lis.suppliers.taxNumberHint')"></sa-control>
          <sa-control formControlName="commercialRegister"
            [label]="t('lis.suppliers.fields.commercialRegister')"></sa-control>

          <sa-control formControlName="address" class="sm:col-span-2"
            [label]="t('lis.suppliers.fields.address')"></sa-control>

          <sa-control type="textarea" [rows]="2" formControlName="notes" class="sm:col-span-2"
            [label]="t('lis.suppliers.fields.notes')"></sa-control>

          <div class="grid gap-1 sm:col-span-2">
            <sa-selection type="switch" formControlName="isActive">
              {{ t('lis.suppliers.fields.isActive') }}
            </sa-selection>
            <p class="text-xs text-ink-secondary">{{ t('lis.suppliers.isActiveHint') }}</p>
          </div>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<SupplierRow | null, SupplierRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', [Validators.required, Validators.maxLength(MAX.name)]),
          // Optional: left blank, the backend generates `SUP-00001`.
          code: fb.control('', Validators.maxLength(MAX.code)),
          contactPerson: fb.control('', Validators.maxLength(MAX.contactPerson)),
          phone: fb.control('', Validators.maxLength(MAX.phone)),
          email: fb.control('', Validators.maxLength(MAX.email)),
          taxNumber: fb.control('', Validators.maxLength(MAX.taxNumber)),
          commercialRegister: fb.control('', Validators.maxLength(MAX.commercialRegister)),
          address: fb.control('', Validators.maxLength(MAX.address)),
          notes: fb.control('', Validators.maxLength(MAX.notes)),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<SupplierModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(SuppliersApi).get(value);
      },
      toForm: (row) => supplierToForm(row),
      submit: (value) => {
        const v = value as SupplierFormValue;
        const api = inject(SuppliersApi);
        const body = supplierPayload(v);
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.suppliers.saved',
      embedded: true,
    }),
  ],
})
export class SupplierFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<SupplierRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<SupplierModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => this.dialogRef.close(saved));
  }
}

/** A loaded supplier as the form holds it — every optional field a string. */
function supplierToForm(row: SupplierRow | null): SupplierFormValue {
  return {
    id: row?._id ?? null,
    name: row?.name ?? '',
    code: row?.code ?? '',
    contactPerson: row?.contactPerson ?? '',
    phone: row?.phone ?? '',
    email: row?.email ?? '',
    taxNumber: row?.taxNumber ?? '',
    commercialRegister: row?.commercialRegister ?? '',
    address: row?.address ?? '',
    notes: row?.notes ?? '',
    isActive: row ? row.isActive !== false : true,
  };
}

/**
 * The body for both writes. Every optional text goes out trimmed, and an empty
 * one as `''` — the value that clears it (a `null` is dropped by the API).
 */
function supplierPayload(v: SupplierFormValue): SupplierPayload {
  const code = v.code.trim();
  return {
    name: v.name.trim(),
    ...(code ? { code } : {}),
    contactPerson: v.contactPerson.trim(),
    phone: v.phone.trim(),
    email: v.email.trim(),
    taxNumber: v.taxNumber.trim(),
    commercialRegister: v.commercialRegister.trim(),
    address: v.address.trim(),
    notes: v.notes.trim(),
    isActive: v.isActive,
  };
}
