import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { ProductionLinesApi } from '../data-access/manufacturing.api';
import {
  ProductionLinePayload,
  ProductionLineRow,
} from '../data-access/manufacturing.models';

interface LineModalData {
  value: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a production line.
 *
 * The capacity block is labelled as **planning figures** in its own hint, because
 * nothing enforces them: a mill runs over its nameplate for a shift and the
 * software must not describe the brochure instead of the factory. They are what
 * a planning screen compares against and what a variance is measured from.
 */
@Component({
  selector: 'app-production-line-form-modal',
  templateUrl: './production-line-form-modal.html',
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
    StatusChanger,
  ],
  providers: [
    provideFormStore<ProductionLineRow | null, ProductionLineRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          outputWarehouseId: fb.control<ObjectId | null>(null),
          departmentId: fb.control<ObjectId | null>(null),
          capacityPerHour: fb.control<number | null>(null),
          maxWidth: fb.control<number | null>(null),
          minGsm: fb.control<number | null>(null),
          maxGsm: fb.control<number | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<LineModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(ProductionLinesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              outputWarehouseId: row.outputWarehouseId ?? null,
              departmentId: row.departmentId ?? null,
              capacityPerHour: row.capacityPerHour ?? null,
              maxWidth: row.maxWidth ?? null,
              minGsm: row.minGsm ?? null,
              maxGsm: row.maxGsm ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              outputWarehouseId: null,
              departmentId: null,
              capacityPerHour: null,
              maxWidth: null,
              minGsm: null,
              maxGsm: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(ProductionLinesApi);

        const body: ProductionLinePayload = {
          name: v.name,
          outputWarehouseId: v.outputWarehouseId || undefined,
          departmentId: v.departmentId || undefined,
          capacityPerHour: num(v.capacityPerHour),
          maxWidth: num(v.maxWidth),
          minGsm: num(v.minGsm),
          maxGsm: num(v.maxGsm),
          description: String(v.description ?? '').trim(),
          isActive: Boolean(v.isActive),
        };
        const code = String(v.code ?? '').trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.productionLines.saved',
      embedded: true,
    }),
  ],
})
export class ProductionLineFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    ProductionLineRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<LineModalData>(DIALOG_DATA).value === 'new';
}
