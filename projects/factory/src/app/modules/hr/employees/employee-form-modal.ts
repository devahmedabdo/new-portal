import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of, switchMap } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import {
  EmployeesApi,
  PositionsApi,
  SectionsApi,
} from '../data-access/hr.api';
import {
  EmployeeEnums,
  EmployeeLookup,
  EmployeePayload,
  EmployeeRow,
  OrgLookup,
} from '../data-access/hr.models';

interface EmployeeModalData {
  value: string;
}

/** Blank numeric input yields '' or null; neither should reach the API. */
function num(value: unknown): number | null {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * Create or edit an employee.
 *
 * THE PLACEMENT RULE shapes this form. Department, section and position
 * describe one place and are validated AS A SET, including on a PATCH that only
 * mentions one of them:
 *
 * - a section must belong to the department;
 * - a position tied to a department may only be held inside it, while one tied
 *   to no department is company-wide and holdable anywhere.
 *
 * So the form is driven from the department: pick it first, then the section
 * and position pickers load from `/sections/lookup?departmentId=` and
 * `/positions/lookup?departmentId=`, which return exactly the valid choices —
 * the positions lookup including the company-wide ones. Changing the department
 * clears both, because the server re-checks the section already stored and
 * would otherwise 422 on a field the user never touched.
 *
 * `name` is a PLAIN STRING, not a bilingual pair. A person has one name.
 *
 * `employmentStatus` is not `status`: the latter is the soft-delete column
 * every record carries. Ending employment is done through the Terminate action,
 * not by setting the status here — that route also clears the person from the
 * units they headed and earns its own audit line.
 *
 * Setting a shift does not just stamp a field: it opens a dated period on the
 * shift timeline, starting at the hire date on create and TODAY on a change, so
 * history keeps scoring against what was actually worked. Without a shift, a
 * present day cannot be recorded at all.
 */
@Component({
  selector: 'app-employee-form-modal',
  templateUrl: './employee-form-modal.html',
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
  providers: [
    provideFormStore<EmployeeRow | null, EmployeeRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.control('', Validators.required),
          deviceUserId: fb.control(''),
          nationalId: fb.control(''),
          gender: fb.control<string | null>(null),
          birthDate: fb.control(''),
          phone: fb.control(''),
          email: fb.control(''),
          address: fb.control(''),

          departmentId: fb.control<ObjectId | null>(null, Validators.required),
          sectionId: fb.control<ObjectId | null>(null),
          positionId: fb.control<ObjectId | null>(null),
          managerId: fb.control<ObjectId | null>(null),
          shiftId: fb.control<ObjectId | null>(null),

          hireDate: fb.control('', Validators.required),
          employmentType: fb.control<string>('full_time'),
          salaryType: fb.control<string>('monthly'),
          baseSalary: fb.control<number | null>(null),
          bankName: fb.control(''),
          bankAccount: fb.control(''),

          emergencyContact: fb.group({
            name: fb.control(''),
            phone: fb.control(''),
            relation: fb.control(''),
          }),

          notes: fb.control(''),
        });
      },
      load: () => {
        const { value } = inject<EmployeeModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(EmployeesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              deviceUserId: row.deviceUserId ?? '',
              nationalId: row.nationalId ?? '',
              gender: row.gender ?? null,
              birthDate: (row.birthDate ?? '').slice(0, 10),
              phone: row.phone ?? '',
              email: row.email ?? '',
              address: row.address ?? '',
              departmentId: row.departmentId,
              sectionId: row.sectionId ?? null,
              positionId: row.positionId ?? null,
              managerId: row.managerId ?? null,
              shiftId: row.shiftId ?? null,
              hireDate: (row.hireDate ?? '').slice(0, 10),
              employmentType: row.employmentType,
              salaryType: row.salaryType,
              baseSalary: row.baseSalary ?? null,
              bankName: row.bankName ?? '',
              bankAccount: row.bankAccount ?? '',
              emergencyContact: {
                name: row.emergencyContact?.name ?? '',
                phone: row.emergencyContact?.phone ?? '',
                relation: row.emergencyContact?.relation ?? '',
              },
              notes: row.notes ?? '',
            }
          : {
              id: null,
              code: '',
              name: '',
              deviceUserId: '',
              nationalId: '',
              gender: null,
              birthDate: '',
              phone: '',
              email: '',
              address: '',
              departmentId: null,
              sectionId: null,
              positionId: null,
              managerId: null,
              shiftId: null,
              hireDate: '',
              employmentType: 'full_time',
              salaryType: 'monthly',
              baseSalary: null,
              bankName: '',
              bankAccount: '',
              emergencyContact: { name: '', phone: '', relation: '' },
              notes: '',
            },
      submit: (value) => {
        const v = value as Record<string, unknown>;
        const api = inject(EmployeesApi);
        const str = (k: string) => String(v[k] ?? '').trim();
        const contact = (v['emergencyContact'] ?? {}) as Record<string, string>;

        const body: EmployeePayload = {
          name: str('name'),
          nationalId: str('nationalId'),
          // Null, not '', so clearing it actually unlinks the terminal id —
          // the field is uniquely indexed and an empty string would collide.
          deviceUserId: str('deviceUserId') || null,
          gender: (v['gender'] as EmployeePayload['gender']) || null,
          birthDate: str('birthDate') || null,
          phone: str('phone'),
          email: str('email'),
          address: str('address'),
          departmentId: v['departmentId'] as ObjectId,
          sectionId: (v['sectionId'] as ObjectId) || null,
          positionId: (v['positionId'] as ObjectId) || null,
          managerId: (v['managerId'] as ObjectId) || null,
          shiftId: (v['shiftId'] as ObjectId) || null,
          hireDate: str('hireDate'),
          employmentType: v['employmentType'] as EmployeePayload['employmentType'],
          salaryType: v['salaryType'] as EmployeePayload['salaryType'],
          baseSalary: num(v['baseSalary']),
          bankName: str('bankName'),
          bankAccount: str('bankAccount'),
          emergencyContact: {
            name: (contact['name'] ?? '').trim(),
            phone: (contact['phone'] ?? '').trim(),
            relation: (contact['relation'] ?? '').trim(),
          },
          notes: str('notes'),
        };
        const code = str('code').toUpperCase();
        if (code) body.code = code;

        const id = v['id'] as ObjectId | null;
        return id ? api.update(id, body) : api.create(body);
      },
      successToastKey: 'factory.employees.saved',
      embedded: true,
    }),
  ],
})
export class EmployeeFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<EmployeeRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<EmployeeModalData>(DIALOG_DATA).value === 'new';

  private readonly employees = inject(EmployeesApi);
  private readonly sectionsApi = inject(SectionsApi);
  private readonly positionsApi = inject(PositionsApi);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly enums = signal<EmployeeEnums>({
    genders: [],
    employmentTypes: [],
    employmentStatuses: [],
    salaryTypes: [],
  });

  protected readonly sections = signal<OrgLookup[]>([]);
  protected readonly positions = signal<OrgLookup[]>([]);
  protected readonly managers = signal<EmployeeLookup[]>([]);

  /** Mirrors the control; a FormControl is not a signal, so a computed needs it. */
  private readonly departmentId = signal<ObjectId | null>(null);
  protected readonly hasDepartment = computed(() => this.departmentId() !== null);

  constructor() {
    this.employees
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.employees
      .lookup()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((rows) => this.managers.set(rows));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));

    // Every department change reloads the two dependent pickers with exactly
    // the choices that department allows.
    this.form
      .get('departmentId')
      ?.valueChanges.pipe(
        takeUntilDestroyed(this.destroyRef),
        switchMap((id: ObjectId | null) => {
          const previous = this.departmentId();
          this.departmentId.set(id ?? null);
          if (previous && previous !== id) this.clearPlacement();
          if (!id) {
            this.sections.set([]);
            this.positions.set([]);
            return of(null);
          }
          return this.sectionsApi.lookupFor(id).pipe(
            switchMap((sections) => {
              this.sections.set(sections);
              return this.positionsApi.lookupFor(id);
            }),
          );
        }),
      )
      .subscribe((positions) => {
        if (positions) this.positions.set(positions);
      });
  }

  /**
   * Drop the section and position when the department changes.
   *
   * The server validates the three as a set against the MERGED record, so a
   * PATCH that only sent `departmentId` still fails on the section already
   * stored — an error pointing at a field the user never touched.
   */
  private clearPlacement(): void {
    this.form.get('sectionId')?.setValue(null);
    this.form.get('positionId')?.setValue(null);
  }
}
