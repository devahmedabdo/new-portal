import { DIALOG_DATA } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Datepicker, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { MachinesApi } from '../data-access/manufacturing.api';
import { MachineEnums, MachinePayload, MachineRow } from '../data-access/manufacturing.models';

interface MachineModalData {
  value: string;
}

function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit a machine.
 *
 * The line is **required** — a machine with no line cannot be scheduled and
 * appears on no line's process, so it is a record nobody can act on. The server
 * enforces it; the picker has no empty option rather than offering a save that
 * fails.
 *
 * There is no running/stopped control here on purpose: `isActive` is retirement.
 * Whether a machine is turning is read from downtime records and stage runs, and
 * a stored flag goes stale the first morning somebody forgets it.
 */
@Component({
  selector: 'app-machine-form-modal',
  templateUrl: './machine-form-modal.html',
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
    StatusChanger,
  ],
  providers: [
    provideFormStore<MachineRow | null, MachineRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          productionLineId: fb.control<ObjectId | null>(null, Validators.required),
          machineType: fb.control('other'),
          manufacturer: fb.control(''),
          model: fb.control(''),
          serialNumber: fb.control(''),
          commissionedAt: fb.control(''),
          capacityPerHour: fb.control<number | null>(null),
          hourlyRate: fb.control<number | null>(null),
          notes: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<MachineModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(MachinesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              productionLineId: row.productionLineId,
              machineType: row.machineType,
              manufacturer: row.manufacturer ?? '',
              model: row.model ?? '',
              serialNumber: row.serialNumber ?? '',
              commissionedAt: row.commissionedAt ? row.commissionedAt.slice(0, 10) : '',
              capacityPerHour: row.capacityPerHour ?? null,
              hourlyRate: row.hourlyRate ?? null,
              notes: row.notes ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' } as LocalizedText,
              productionLineId: null,
              machineType: 'other',
              manufacturer: '',
              model: '',
              serialNumber: '',
              commissionedAt: '',
              capacityPerHour: null,
              hourlyRate: null,
              notes: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as any;
        const api = inject(MachinesApi);

        const body: MachinePayload = {
          name: v.name,
          productionLineId: v.productionLineId,
          machineType: v.machineType,
          manufacturer: String(v.manufacturer ?? '').trim() || undefined,
          model: String(v.model ?? '').trim() || undefined,
          serialNumber: String(v.serialNumber ?? '').trim() || undefined,
          commissionedAt: String(v.commissionedAt ?? '').trim() || undefined,
          capacityPerHour: num(v.capacityPerHour),
          hourlyRate: num(v.hourlyRate),
          notes: String(v.notes ?? '').trim() || undefined,
          isActive: Boolean(v.isActive),
        };

        const code = String(v.code ?? '')
          .trim()
          .toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.machines.saved',
      embedded: true,
    }),
  ],
})
export class MachineFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<MachineRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<MachineModalData>(DIALOG_DATA).value === 'new';

  private readonly api = inject(MachinesApi);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<MachineEnums>({ types: [] });

  constructor() {
    this.api
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));
  }
}
