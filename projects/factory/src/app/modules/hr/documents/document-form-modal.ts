import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  AbstractControl,
  NonNullableFormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Datepicker, Option, SaControl, Select } from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { EmployeeDocumentsApi } from '../data-access/hr.api';
import {
  EmployeeDocumentEnums,
  EmployeeDocumentPayload,
  EmployeeDocumentRow,
} from '../data-access/hr.models';

interface DocumentModalData {
  value: string;
  /**
   * Pre-selected employee, when the caller already knows who this is for — the
   * employee profile's tabs open every one of these forms.
   *
   * Seeded in `form()` rather than in `toForm()`, which does not run in an
   * injection context; the "new record" branch there omits `employeeId` so the
   * store's `patchValue` cannot overwrite the seed.
   */
  employeeId?: ObjectId;
}

interface DocumentFormValue {
  id: ObjectId | null;
  employeeId: ObjectId | null;
  documentType: string;
  documentNumber: string;
  issueDate: string;
  expiryDate: string;
  issuedBy: string;
  notes: string;
}

function day(value: unknown): string {
  return String(value ?? '').trim().slice(0, 10);
}

/** The one ordering the server refuses, said before Save. */
function datesValidator(group: AbstractControl): ValidationErrors | null {
  const issued = day(group.get('issueDate')?.value);
  const expires = day(group.get('expiryDate')?.value);
  if (!issued || !expires) return null;
  return expires < issued ? { expiryBeforeIssue: true } : null;
}

/**
 * Record a document. THE FILE IS A SEPARATE STEP — see the list page.
 *
 * LEAVING THE EXPIRY DATE EMPTY IS A REAL CHOICE, not an omission: it makes the
 * document permanent, which is right for a birth certificate and wrong for a
 * residency permit. The form says so, because an empty date silently defaulting
 * either way is how a work permit stops being tracked.
 */
@Component({
  selector: 'app-document-form-modal',
  templateUrl: './document-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Datepicker,
    Select,
    Option,
    Alert,
  ],
  providers: [
    provideFormStore<EmployeeDocumentRow | null, EmployeeDocumentRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group(
          {
            id: fb.control<ObjectId | null>(null),
            employeeId: fb.control<ObjectId | null>(

              inject<DocumentModalData>(DIALOG_DATA).employeeId ?? null,

              Validators.required,

            ),
            documentType: fb.control('', Validators.required),
            documentNumber: fb.control(''),
            issueDate: fb.control(''),
            expiryDate: fb.control(''),
            issuedBy: fb.control(''),
            notes: fb.control(''),
          },
          { validators: datesValidator },
        );
      },
      load: () => {
        const { value } = inject<DocumentModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(EmployeeDocumentsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              employeeId: row.employeeId,
              documentType: row.documentType,
              documentNumber: row.documentNumber ?? '',
              issueDate: (row.issueDate ?? '').slice(0, 10),
              expiryDate: (row.expiryDate ?? '').slice(0, 10),
              issuedBy: row.issuedBy ?? '',
              notes: row.notes ?? '',
            }
          : {
              id: null,
              // employeeId is omitted on purpose — see the note on the modal data.
              documentType: '',
              documentNumber: '',
              issueDate: '',
              expiryDate: '',
              issuedBy: '',
              notes: '',
            },
      submit: (value) => {
        const v = value as unknown as DocumentFormValue;
        const api = inject(EmployeeDocumentsApi);

        const body: EmployeeDocumentPayload = {
          employeeId: v.employeeId as ObjectId,
          documentType: v.documentType,
          documentNumber: v.documentNumber?.trim() ?? '',
          issuedBy: v.issuedBy?.trim() ?? '',
          notes: v.notes?.trim() ?? '',
          // Explicit null rather than omitted, so clearing the date on an edit
          // actually makes the document permanent instead of leaving the stored
          // expiry in place.
          expiryDate: day(v.expiryDate) || null,
        };
        const issued = day(v.issueDate);
        if (issued) body.issueDate = issued;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.documents.saved',
      embedded: true,
    }),
  ],
})
export class DocumentFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<
    EmployeeDocumentRow | null,
    unknown
  >;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<DocumentModalData>(DIALOG_DATA).value === 'new';
  protected readonly enums = signal<EmployeeDocumentEnums>({
    documentTypes: [],
    expiryStates: [],
  });

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    inject(EmployeeDocumentsApi)
      .enums()
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((enums) => this.enums.set(enums));

    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
