import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { of } from 'rxjs';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, SaControl, Selection } from '@space/ui';

import { LocalizedText, ObjectId } from '../../../core/models/erp.models';
import { LeaveTypesApi } from '../data-access/hr.api';
import { LeaveTypePayload, LeaveTypeRow } from '../data-access/hr.models';

interface LeaveTypeModalData {
  value: string;
}

interface LeaveTypeFormValue {
  id: ObjectId | null;
  code: string;
  name: LocalizedText;
  description: string;
  paid: boolean;
  defaultDays: number | string;
  requiresApproval: boolean;
  tracksBalance: boolean;
  allowNegativeBalance: boolean;
}

/** Blank numeric input yields `''`; the entitlement seed defaults to 0. */
function days(value: unknown): number {
  if (value === null || value === undefined || value === '') return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

/**
 * Create or edit a leave type.
 *
 * The four flags are the substance of this form — each changes what happens
 * when somebody asks for this kind of leave, so each carries its consequence
 * rather than a bare label:
 *
 * - `paid` does NOTHING yet. Turning unpaid days into a deduction is a payroll
 *   decision and that run does not exist; it is captured so the policy is
 *   already right when it does.
 * - `requiresApproval: false` means a request is approved the moment it is
 *   created — the model for a documented sick day recorded after the fact.
 * - `tracksBalance: false` opens no balance and enforces no limit, which is the
 *   usual setting for unpaid leave.
 * - `allowNegativeBalance` is the escape most factories need: refusing to let
 *   annual leave be borrowed against next year just pushes the arrangement into
 *   a notebook.
 *
 * CHANGING `defaultDays` AFFECTS ONLY BALANCES OPENED AFTERWARDS. Existing ones
 * keep the entitlement they were given, which is the point of storing it per
 * balance rather than reading it from here.
 */
@Component({
  selector: 'app-leave-type-form-modal',
  templateUrl: './leave-type-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    Form,
    FormSaveBar,
    SaControl,
    Selection,
    Alert,
  ],
  providers: [
    provideFormStore<LeaveTypeRow | null, LeaveTypeRow>({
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
          paid: fb.control(true),
          defaultDays: fb.control<number | string>(0),
          requiresApproval: fb.control(true),
          tracksBalance: fb.control(true),
          allowNegativeBalance: fb.control(false),
        });
      },
      load: () => {
        const { value } = inject<LeaveTypeModalData>(DIALOG_DATA);
        return value === 'new' ? of(null) : inject(LeaveTypesApi).get(value);
      },
      toForm: (row) =>
        row
          ? {
              id: row._id,
              code: row.code,
              name: row.name,
              description: row.description ?? '',
              paid: row.paid,
              defaultDays: row.defaultDays ?? 0,
              requiresApproval: row.requiresApproval,
              tracksBalance: row.tracksBalance,
              allowNegativeBalance: row.allowNegativeBalance,
            }
          : {
              id: null,
              code: '',
              name: { ar: '', en: '' },
              description: '',
              paid: true,
              defaultDays: 0,
              requiresApproval: true,
              tracksBalance: true,
              allowNegativeBalance: false,
            },
      submit: (value) => {
        const v = value as unknown as LeaveTypeFormValue;
        const api = inject(LeaveTypesApi);

        const tracks = v.tracksBalance;
        const body: LeaveTypePayload = {
          name: v.name,
          description: v.description?.trim() ?? '',
          paid: v.paid,
          // A type that tracks no balance has no entitlement to seed, and no
          // balance to let run negative — sending either would store a setting
          // that can never apply.
          defaultDays: tracks ? days(v.defaultDays) : 0,
          requiresApproval: v.requiresApproval,
          tracksBalance: tracks,
          allowNegativeBalance: tracks ? v.allowNegativeBalance : false,
        };
        const code = v.code?.trim().toUpperCase();
        if (code) body.code = code;

        return v.id ? api.update(v.id, body) : api.create(body);
      },
      successToastKey: 'factory.leaveTypes.saved',
      embedded: true,
    }),
  ],
})
export class LeaveTypeFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<LeaveTypeRow | null, unknown>;
  protected readonly form = this.store.form;
  protected readonly isNew = inject<LeaveTypeModalData>(DIALOG_DATA).value === 'new';

  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  constructor() {
    this.store.saved$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.dialogRef.close(true));
  }
}
