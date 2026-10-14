import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select } from '@space/ui';

import { BLOOD_GROUPS, GENDERS } from '../../core/models/lis.enums';
import { ObjectId } from '../../core/models/lis.models';
import { AgeFields } from '../../shared/age-fields/age-fields';
import { PatientsApi } from './data-access/patients.api';
import { PatientPayload, PatientRow } from './data-access/patients.models';

interface PatientModalData {
  /** `'new'` or a patient id. */
  value: string;
}

/**
 * Create / edit a patient (API guide section 5.1).
 *
 * `code` is generated server-side, so it is never part of the form. On PATCH
 * every field is optional, but the form still sends the full record — the
 * server ignores what did not change.
 *
 * The age is typed as years, months and days, or the date of birth picked
 * (`app-age-fields`); what is saved is the date of birth either way.
 */
@Component({
  selector: 'app-patient-form-modal',
  templateUrl: './patient-form-modal.html',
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
    AgeFields,
  ],
  providers: [
    provideFormStore<PatientRow | null, PatientRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          // One field, not a bilingual pair: a person's name is a proper noun,
          // not translatable content, and the API now rejects `{ ar, en }` here.
          name: fb.control('', Validators.required),
          gender: fb.control<string>('male', Validators.required),
          dateOfBirth: fb.control<string>('', Validators.required),
          phone: fb.control<string>('', Validators.required),
          nationalId: fb.control<string | null>(null),
          bloodGroup: fb.control<string | null>(null),
          insuranceCompany: fb.control<ObjectId | null>(null),
          insuranceCardNumber: fb.control<string | null>(null),
          notes: fb.control<string | null>(null),
        });
      },
      load: () => {
        const { value } = inject<PatientModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PatientsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              name: row.name,
              gender: row.gender,
              // The API returns an ISO timestamp; the date input wants a day.
              dateOfBirth: (row.dateOfBirth ?? '').slice(0, 10),
              phone: row.phone,
              nationalId: row.nationalId ?? null,
              bloodGroup: row.bloodGroup ?? null,
              insuranceCompany:
                typeof row.insuranceCompany === 'string'
                  ? row.insuranceCompany
                  : (row.insuranceCompany?._id ?? null),
              insuranceCardNumber: row.insuranceCardNumber ?? null,
              notes: row.notes ?? null,
            }
          : {
              id: null,
              name: '',
              gender: 'male',
              dateOfBirth: '',
              phone: '',
              nationalId: null,
              bloodGroup: null,
              insuranceCompany: null,
              insuranceCardNumber: null,
              notes: null,
            },
      submit: (value) => {
        const v = value as { id: ObjectId | null } & PatientPayload;
        const api = inject(PatientsApi);
        const body: PatientPayload = {
          name: v.name,
          gender: v.gender,
          dateOfBirth: v.dateOfBirth,
          phone: v.phone,
          nationalId: v.nationalId || null,
          bloodGroup: v.bloodGroup || null,
          insuranceCompany: v.insuranceCompany || null,
          insuranceCardNumber: v.insuranceCardNumber || null,
          notes: v.notes || null,
        };
        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'lis.patients.saved',
      embedded: true,
    }),
  ],
})
export class PatientFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<PatientRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PatientModalData>(DIALOG_DATA).value === 'new';

  /** Written by the age boxes and the date picker alike. */
  protected readonly dateOfBirthControl = this.form.get('dateOfBirth') as FormControl<string>;

  protected readonly genders = GENDERS;
  protected readonly bloodGroups = BLOOD_GROUPS;

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close());
  }
}
