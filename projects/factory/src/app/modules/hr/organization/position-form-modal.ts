import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Option, SaControl, Select, StatusChanger } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { PositionsApi } from '../data-access/hr.api';
import { PositionPayload, PositionRow } from '../data-access/hr.models';

interface PositionModalData {
  value: string;
}

interface PositionFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  departmentId: ObjectId | null;
  description: string;
  isActive: boolean;
}

/**
 * Create or edit a position.
 *
 * `departmentId` is OPTIONAL, and leaving it empty is a real choice rather than
 * an omission: a position with no department is COMPANY-WIDE and holdable in
 * any of them ("Driver", "Administrator"), while one tied to a department may
 * only be held inside it ("Machine Operator" in Production).
 *
 * NARROWING is the direction that can fail. Tying a company-wide position to a
 * department is refused while anyone outside that department holds it, because
 * it would leave those people in a combination the employee form rejects.
 * Widening back to company-wide is always allowed — nothing becomes invalid by
 * removing a restriction.
 */
@Component({
  selector: 'app-position-form-modal',
  templateUrl: './position-form-modal.html',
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
    provideFormStore<PositionRow | null, PositionRow>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          id: fb.control<ObjectId | null>(null),
          code: fb.control(''),
          name: fb.group({
            ar: fb.control('', Validators.required),
            en: fb.control('', Validators.required),
          }),
          departmentId: fb.control<ObjectId | null>(null),
          description: fb.control(''),
          isActive: fb.control(true),
        });
      },
      load: () => {
        const { value } = inject<PositionModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(PositionsApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              departmentId: row.departmentId ?? null,
              description: row.description ?? '',
              isActive: row.isActive,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              departmentId: null,
              description: '',
              isActive: true,
            },
      submit: (value) => {
        const v = value as unknown as PositionFormValue;
        const api = inject(PositionsApi);

        const body: PositionPayload = {
          name: v.name,
          // Explicit null widens the job back to company-wide.
          departmentId: v.departmentId || null,
          description: v.description?.trim() ?? '',
          isActive: v.isActive,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.positions.saved',
      embedded: true,
    }),
  ],
})
export class PositionFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<PositionRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<PositionModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
