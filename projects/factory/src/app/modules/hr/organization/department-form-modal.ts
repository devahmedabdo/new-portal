import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { DepartmentsApi, EmployeesApi } from '../data-access/hr.api';
import { DepartmentPayload, DepartmentRow, EmployeeLookup } from '../data-access/hr.models';

interface DepartmentModalData {
  value: string;
}

interface DepartmentFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  description: string;
  managerId: ObjectId | null;
  costCenter: string;
  isActive: boolean;
}

/**
 * Create or edit a department.
 *
 * The manager picker is fed by `GET /employees/lookup`, NOT `/users/lookup` — a
 * department head usually has no login at all. Naming one is informational: it
 * grants no permission over the department or over anyone in it.
 *
 * Creating the first department before anyone is hired is the normal order, so
 * the manager is optional and appointed later.
 *
 * Terminating an employee clears them from `managerId` on every department they
 * headed, which is why the list refetches after a termination rather than
 * trusting the rows it already has.
 */
@Component({
  selector: 'app-department-form-modal',
  templateUrl: './department-form-modal.html',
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
    provideFormStore<DepartmentRow | null, DepartmentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          description: fb.control(''),
          managerId: fb.control<ObjectId | null>(null),
          costCenter: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<DepartmentModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(DepartmentsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              description: row.description ?? '',
              managerId: row.managerId ?? null,
              costCenter: row.costCenter ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              description: '',
              managerId: null,
              costCenter: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as DepartmentFormValue;
        const api = inject(DepartmentsApi);

        const body: DepartmentPayload = {
          name: v.name,
          // `''` clears these; `null` would read as "leave unchanged".
          description: v.description?.trim() ?? '',
          costCenter: v.costCenter?.trim() ?? '',
          managerId: v.managerId || null,
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.departments.saved',
      embedded: true,
    }),
  ],
})
export class DepartmentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<DepartmentRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<DepartmentModalData>(DIALOG_DATA).value === 'new';

  private readonly employees = inject(EmployeesApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  /**
   * Fetched here rather than through `<sa-select api="…">` because the employee
   * lookup is not one of the cached dropdown sources — it changes as people are
   * hired and terminated, and a cached list would keep offering someone who has
   * left.
   */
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
