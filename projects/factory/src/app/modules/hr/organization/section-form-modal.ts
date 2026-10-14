import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { EmployeesApi, SectionsApi } from '../data-access/hr.api';
import { EmployeeLookup, SectionPayload, SectionRow } from '../data-access/hr.models';

interface SectionModalData {
  value: string;
}

interface SectionFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  departmentId: ObjectId;
  description: string;
  managerId: ObjectId | null;
  isActive: boolean;
}

/**
 * Create or edit a section.
 *
 * `departmentId` is REQUIRED, unlike a position's: a section with no department
 * is not a subdivision of anything.
 *
 * MOVING a section to another department is refused while anyone is in it —
 * each of those employees would be left holding a section from a department
 * they are not in, which is the exact combination the employee form refuses to
 * create. That cannot be predicted from here, so the 422 lands on the field and
 * the hint explains the way out: empty the section, or make a new one under the
 * target department.
 *
 * The manager is an EMPLOYEE, not a user — a section head usually has no login
 * — and naming one grants no permissions.
 */
@Component({
  selector: 'app-section-form-modal',
  templateUrl: './section-form-modal.html',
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
    StatusChanger,
  ],
  providers: [
    provideFormStore<SectionRow | null, SectionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          departmentId: fb.control<ObjectId | null>(null, Validators.required),
          description: fb.control(''),
          managerId: fb.control<ObjectId | null>(null),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<SectionModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(SectionsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              departmentId: row.departmentId,
              description: row.description ?? '',
              managerId: row.managerId ?? null,
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              departmentId: null,
              description: '',
              managerId: null,
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as SectionFormValue;
        const api = inject(SectionsApi);

        const body: SectionPayload = {
          name: v.name,
          departmentId: v.departmentId,
          description: v.description?.trim() ?? '',
          managerId: v.managerId || null,
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.sections.saved',
      embedded: true,
    }),
  ],
})
export class SectionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<SectionRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<SectionModalData>(DIALOG_DATA).value === 'new';

  private readonly employees = inject(EmployeesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly managers = signal<EmployeeLookup[]>([]);

  constructor() {
    this.employees
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.managers.set(rows));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
