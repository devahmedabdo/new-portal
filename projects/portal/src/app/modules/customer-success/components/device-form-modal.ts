import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { Form, FormSaveBar, FormStore, FormStoreProvider, provideFormStore } from '@space-ui/form';
import { ModalShell } from '@space-ui/modal';
import { Option, SaControl, Select } from '@space-ui/ui';
import { of } from 'rxjs';

import { Uuid } from '../../../core/models/hd.models';
import { CustomerSuccessApi } from '../data-access/customer-success.api';
import {
  CS_DEVICE_TYPES,
  CsAddDevicePayload,
  CsBranch,
  CsDeviceType,
  CsLogEntry,
} from '../data-access/customer-success.models';

/** What the modal hands back: the log entry plus where the device landed. */
export interface DeviceCreated {
  log: CsLogEntry;
  branchUuid: Uuid;
}

export interface DeviceModalData {
  registerUuid: Uuid;
  branches: CsBranch[];
  /** Device types whose limit is already fully used — offered but disabled. */
  exhausted: CsDeviceType[];
}

/**
 * Register a device against one of the tenant's branches.
 *
 * A type whose limit is already spent stays in the list but cannot be picked:
 * hiding it would leave the operator wondering where POS went, when the real
 * answer is "raise the limit first".
 */
@Component({
  selector: 'app-device-form-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, Form, FormSaveBar, SaControl, Select, Option],
  providers: [
    provideFormStore<null, CsLogEntry>({
      form: () => {
        const fb = inject(NonNullableFormBuilder);
        return fb.group({
          nameAr: fb.control('', Validators.required),
          nameEn: fb.control('', Validators.required),
          type: fb.control<CsDeviceType | null>(null, Validators.required),
          branch_id: fb.control<Uuid | null>(null, Validators.required),
        });
      },
      load: () => of(null),
      submit: (value) => {
        const { nameAr, nameEn, type, branch_id } = value as {
          nameAr: string;
          nameEn: string;
          type: CsDeviceType;
          branch_id: Uuid;
        };
        const payload: CsAddDevicePayload = {
          name: { ar: nameAr, en: nameEn },
          type,
          branch_id,
        };
        const { registerUuid } = inject<DeviceModalData>(DIALOG_DATA);
        return inject(CustomerSuccessApi).addDevice(registerUuid, payload);
      },
      successToastKey: 'hd.cs.system.deviceAdded',
      embedded: true,
    }),
  ],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('hd.cs.system.addDevice')" size="md" variant="top">
        <form appForm [formGroup]="form" class="grid gap-4 sm:grid-cols-2">
          <sa-control formControlName="nameAr" [required]="true"
            [label]="t('hd.cs.system.fields.deviceNameAr')"></sa-control>
          <sa-control formControlName="nameEn" [required]="true"
            [label]="t('hd.cs.system.fields.deviceNameEn')"></sa-control>

          <sa-select formControlName="type" [required]="true"
            [label]="t('hd.cs.system.fields.deviceType')">
            @for (type of types; track type) {
              <sa-option [value]="type" [disabled]="isExhausted(type)"
                [label]="t('hd.cs.system.deviceType.' + type)"></sa-option>
            }
          </sa-select>

          <sa-select formControlName="branch_id" [required]="true"
            [label]="t('hd.cs.system.fields.branch')">
            @for (branch of data.branches; track branch.uuid) {
              <sa-option [value]="branch.uuid" [label]="branch.name"></sa-option>
            }
          </sa-select>
        </form>

        <app-form-save-bar modalFooter mode="embedded"></app-form-save-bar>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class DeviceFormModal {
  protected readonly store = inject(FormStoreProvider) as FormStore<null, CsLogEntry>;
  protected readonly form = this.store.form;
  protected readonly data = inject<DeviceModalData>(DIALOG_DATA);
  protected readonly types = CS_DEVICE_TYPES;

  private readonly dialogRef = inject(DialogRef);

  constructor() {
    // The created device rides back on the log entry's `extra`, but nothing in
    // the response says WHICH branch it went to — so the chosen branch is read
    // off the form and returned alongside it. Guessing at the call site would
    // mean appending the device to every branch.
    this.store.saved$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((log) => {
        const branchUuid = this.form.get('branch_id')!.value as Uuid;
        this.dialogRef.close({ log, branchUuid } satisfies DeviceCreated);
      });
  }

  protected isExhausted(type: CsDeviceType): boolean {
    return this.data.exhausted.includes(type);
  }
}
