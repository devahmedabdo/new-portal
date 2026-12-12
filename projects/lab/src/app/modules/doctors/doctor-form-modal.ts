import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select, Selection } from '@space/ui';

import { ObjectId } from '../../core/models/lis.models';
import { DoctorsApi } from './data-access/doctors.api';
import {
  ASSISTANT_COMMISSION_TYPES,
  AssistantCommissionType,
  DoctorPayload,
  DoctorRow,
} from './data-access/doctors.models';

interface DoctorModalData {
  value: string;
}

interface DoctorFormValue {
  id: ObjectId | null;
  name: string;
  specialty: string;
  phone: string;
  notes: string;
  commissionEnabled: boolean;
  commissionRate: number | null;
  assistantName: string;
  assistantPhone: string;
  assistantCommissionEnabled: boolean;
  assistantCommissionType: AssistantCommissionType;
  assistantCommissionValue: number | null;
}

/**
 * Create / edit a doctor. A name another live doctor already has — however it
 * is spaced or capitalised — comes back as a 422 under the name.
 */
@Component({
  selector: 'app-doctor-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Selection, Select, Option],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="isNew ? t('lis.doctors.add') : t('lis.doctors.edit')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="name" [required]="true" class="sm:col-span-2"
            [label]="t('lis.doctors.fields.name')"></sa-control>

          <sa-control formControlName="specialty" [label]="t('lis.doctors.fields.specialty')"></sa-control>
          <sa-control type="tel" formControlName="phone" [label]="t('lis.doctors.fields.phone')"></sa-control>

          <sa-control type="textarea" [rows]="2" formControlName="notes" class="sm:col-span-2"
            [label]="t('lis.doctors.fields.notes')"></sa-control>

          <!-- What he earns on the visits he refers: off until switched on. -->
          <div class="rounded-lg border border-edge p-3 sm:col-span-2" data-doctor-commission>
            <sa-selection formControlName="commissionEnabled" type="switch">{{ t('lis.doctors.commission.enabled') }}</sa-selection>
            <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.doctors.commission.hint') }}</p>
            @if (commissionOn()) {
              <sa-control type="number" formControlName="commissionRate" class="mt-3 block" [min]="0" [max]="100"
                [required]="true" [label]="t('lis.doctors.commission.rate')" [hint]="t('lis.doctors.commission.rateHint')"
                data-doctor-commission-rate></sa-control>
            }
          </div>

          <!-- His assistant — who sends his patients — and what the lab pays them ON TOP of him. -->
          <div class="rounded-lg border border-edge p-3 sm:col-span-2" data-doctor-assistant>
            <h4 class="mb-2 text-sm font-medium text-ink">{{ t('lis.doctors.assistant.title') }}</h4>
            <div class="grid gap-3 sm:grid-cols-2">
              <sa-control formControlName="assistantName" [required]="assistantOn()"
                [label]="t('lis.doctors.assistant.name')" data-assistant-name></sa-control>
              <sa-control type="tel" formControlName="assistantPhone" [label]="t('lis.doctors.assistant.phone')"></sa-control>
            </div>
            <sa-selection class="mt-3 block" formControlName="assistantCommissionEnabled" type="switch" data-assistant-switch>
              {{ t('lis.doctors.assistant.enabled') }}
            </sa-selection>
            <p class="mt-1 text-xs text-ink-secondary">{{ t('lis.doctors.assistant.hint') }}</p>
            @if (assistantOn()) {
              <div class="mt-3 grid gap-3 sm:grid-cols-2" data-assistant-commission>
                <sa-select formControlName="assistantCommissionType" [required]="true" [label]="t('lis.doctors.assistant.type')">
                  @for (type of assistantTypes; track type) {
                    <sa-option [value]="type" [label]="t('lis.doctors.assistant.types.' + type)"></sa-option>
                  }
                </sa-select>
                <sa-control type="number" formControlName="assistantCommissionValue" [min]="0"
                  [max]="assistantType() === 'percent' ? 100 : null" [required]="true"
                  [label]="t(assistantType() === 'percent' ? 'lis.doctors.assistant.rate' : 'lis.doctors.assistant.amount')"
                  [hint]="t(assistantType() === 'percent' ? 'lis.doctors.assistant.rateHint' : 'lis.doctors.assistant.amountHint')"
                  data-assistant-value></sa-control>
              </div>
            }
          </div>
        </form>

        <app-form-save-bar modalFooter mode="embedded" />
      </sa-modal-shell>
    </ng-container>
  `,
  providers: [
    provideFormStore<DoctorRow | null, DoctorRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          name: fb.control('', Validators.required),
          specialty: fb.control(''),
          phone: fb.control(''),
          notes: fb.control(''),
          commissionEnabled: fb.control(false),
          commissionRate: fb.control<number | null>(null, [Validators.min(0), Validators.max(100)]),
          assistantName: fb.control(''),
          assistantPhone: fb.control(''),
          assistantCommissionEnabled: fb.control(false),
          assistantCommissionType: fb.control<AssistantCommissionType>('percent'),
          assistantCommissionValue: fb.control<number | null>(null, [Validators.min(0)]),
        });
      },
      load: () => {
        const { value } = inject<DoctorModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DoctorsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              specialty: row.specialty ?? '',
              phone: row.phone ?? '',
              notes: row.notes ?? '',
              commissionEnabled: !!row.commissionEnabled,
              commissionRate: row.commissionRate || null,
              assistantName: row.assistantName ?? '',
              assistantPhone: row.assistantPhone ?? '',
              assistantCommissionEnabled: !!row.assistantCommissionEnabled,
              assistantCommissionType: row.assistantCommissionType ?? 'percent',
              assistantCommissionValue: row.assistantCommissionValue || null,
            }
          : {
              id: null,
              name: '',
              specialty: '',
              phone: '',
              notes: '',
              commissionEnabled: false,
              commissionRate: null,
              assistantName: '',
              assistantPhone: '',
              assistantCommissionEnabled: false,
              assistantCommissionType: 'percent',
              assistantCommissionValue: null,
            },
      submit: (value) => {
        const v = value as DoctorFormValue;
        const api = inject(DoctorsApi);
        // Blanks as null, so an edit that empties a field clears it.
        const body: DoctorPayload = {
          name: v.name.trim(),
          specialty: v.specialty.trim() || null,
          phone: v.phone.trim() || null,
          notes: v.notes.trim() || null,
          // On with no rate is the server's to refuse — at `commissionRate`, under the field.
          commissionEnabled: v.commissionEnabled,
          ...(v.commissionEnabled ? { commissionRate: Number(v.commissionRate) || 0 } : {}),
          assistantName: v.assistantName.trim() || null,
          assistantPhone: v.assistantPhone.trim() || null,
          // On with no name or no value is the server's to refuse — under the field it names.
          assistantCommissionEnabled: v.assistantCommissionEnabled,
          ...(v.assistantCommissionEnabled
            ? { assistantCommissionType: v.assistantCommissionType, assistantCommissionValue: Number(v.assistantCommissionValue) || 0 }
            : {}),
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.doctors.saved',
      embedded: true,
    }),
  ],
})
export class DoctorFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<DoctorRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<DoctorModalData>(DIALOG_DATA).value === 'new';
  /** The rate is asked for only while the commission is on. */
  private readonly commissionControl = this.form.get('commissionEnabled')!;
  protected readonly commissionOn = toSignal(this.commissionControl.valueChanges, {
    initialValue: !!this.commissionControl.value,
  });
  /** The assistant's commission asks for its type and value only while it is on. */
  protected readonly assistantTypes = ASSISTANT_COMMISSION_TYPES;
  private readonly assistantControl = this.form.get('assistantCommissionEnabled')!;
  protected readonly assistantOn = toSignal(this.assistantControl.valueChanges, {
    initialValue: !!this.assistantControl.value,
  });
  private readonly assistantTypeControl = this.form.get('assistantCommissionType')!;
  protected readonly assistantType = toSignal(this.assistantTypeControl.valueChanges, {
    initialValue: this.assistantTypeControl.value as AssistantCommissionType,
  });

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((saved) => this.dialogRef.close(saved));
  }
}
