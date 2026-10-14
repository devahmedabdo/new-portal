import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select, Selection, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { WarehousesApi } from '../data-access/inventory.api';
import {
  WarehousePayload,
  WarehouseRow,
  WarehouseType,
} from '../data-access/inventory.models';

interface WarehouseModalData {
  value: string;
}

interface WarehouseFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  type: WarehouseType;
  address: string;
  phone: string;
  managerId: ObjectId | null;
  isDefault: boolean;
  allowNegativeStock: boolean;
  isActive: boolean;
}

/**
 * Create or edit a warehouse.
 *
 * `isDefault` is editable here as well as through `PATCH /:id/set-default` —
 * both go through the same service method, which demotes the previous default
 * AFTER the write succeeds, so the "at most one" invariant holds either way and
 * there is never an old default to clear from the client.
 *
 * Because another row can change as a result, the list behind this modal
 * refetches on save rather than patching the single row it knows about.
 *
 * `allowNegativeStock` is captured but not yet enforced: the stock-movement
 * module that reads it does not exist. It is per-warehouse on purpose — a mill
 * floor sometimes books consumption before the receipt paperwork catches up,
 * and blocking that stops production to fix data entry, while the
 * finished-goods store should still never go negative.
 *
 * The manager is informational and grants no permissions over the warehouse.
 */
@Component({
  selector: 'app-warehouse-form-modal',
  templateUrl: './warehouse-form-modal.html',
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
    Selection,
    StatusChanger,
  ],
  providers: [
    provideFormStore<WarehouseRow | null, WarehouseRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          type: fb.control<WarehouseType>('general', Validators.required),
          address: fb.control(''),
          phone: fb.control(''),
          managerId: fb.control<ObjectId | null>(null),
          isDefault: fb.control(false),
          allowNegativeStock: fb.control(false),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<WarehouseModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(WarehousesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              type: row.type,
              address: row.address ?? '',
              phone: row.phone ?? '',
              managerId: row.managerId ?? null,
              isDefault: row.isDefault,
              allowNegativeStock: row.allowNegativeStock,
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              type: 'general' as WarehouseType,
              address: '',
              phone: '',
              managerId: null,
              isDefault: false,
              allowNegativeStock: false,
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as WarehouseFormValue;
        const api = inject(WarehousesApi);

        const body: WarehousePayload = {
          name: v.name,
          type: v.type,
          // `''` clears these; `null` would read as "leave unchanged".
          address: v.address?.trim() ?? '',
          phone: v.phone?.trim() ?? '',
          managerId: v.managerId || null,
          isDefault: v.isDefault,
          allowNegativeStock: v.allowNegativeStock,
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.warehouses.saved',
      embedded: true,
    }),
  ],
})
export class WarehouseFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<WarehouseRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<WarehouseModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(WarehousesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly types = signal<WarehouseType[]>([]);

  constructor() {
    this.api
      .types()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((types) => this.types.set(types));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
