import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import {
  NonNullableFormBuilder,
  ReactiveFormsModule,
  Validators,
} from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { ModalShell } from '@space/ui-modal';
import {
  Alert,
  Btn,
  SaControl,
  Option,
  Select,
  ToastService,
} from '@space/ui';

import { ObjectId } from '../../../core/models/erp.models';
import { AttendanceDevicesApi } from '../data-access/hr.api';
import {
  AttendanceDevicePayload,
  AttendancePullProtocol,
} from '../data-access/hr.models';

interface DeviceModalData {
  value: string;
}

/**
 * Register or edit a capture device.
 *
 * NOT a `provideFormStore` form, unlike every other editor in this module: a
 * registration does not return the saved row, it returns the row PLUS a key in
 * clear that will never be shown again. The form store's contract is
 * save-then-close, and dropping the one copy of a credential on the floor to fit
 * it would be the wrong trade.
 *
 * `apiKey` IS ONLY OFFERED ON REGISTRATION, and only because some devices ship
 * with a key that cannot be changed — firmware or an integration that has it
 * baked in and no way to accept a new one. Left empty, the server mints 32
 * CSPRNG bytes, which is the better answer whenever it is possible.
 *
 * On edit the field is gone entirely: the API refuses it there, because a typo in
 * the name must not be able to silently change a credential. Rotating one is its
 * own action on the row.
 */
@Component({
  selector: 'app-device-form-modal',
  templateUrl: './device-form-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    TranslocoDirective,
    ModalShell,
    SaControl,
    Select,
    Option,
    Btn,
    Alert,
  ],
})
export class DeviceFormModal {
  protected readonly isNew =
    inject<DeviceModalData>(DIALOG_DATA).value === 'new';
  protected readonly saving = signal(false);
  protected readonly loading = signal(false);
  protected readonly problem = signal('');

  private readonly id = inject<DeviceModalData>(DIALOG_DATA).value as ObjectId;
  private readonly fb = inject(NonNullableFormBuilder);
  private readonly api = inject(AttendanceDevicesApi);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly form = this.fb.group({
    deviceId: this.fb.control('', Validators.required),
    name: this.fb.control('', Validators.required),
    location: this.fb.control(''),
    apiKey: this.fb.control(''),
    notes: this.fb.control(''),

    // The pull side. Empty `pullProtocol` means "this terminal pushes", and the
    // four fields below are hidden — they are the address the ERP would dial.
    pullProtocol: this.fb.control<'' | AttendancePullProtocol>(''),
    ipAddress: this.fb.control(''),
    port: this.fb.control<number | null>(null),
    username: this.fb.control(''),
    password: this.fb.control(''),
  });

  /**
   * Whether this row is a terminal the ERP fetches from.
   *
   * Drives the rest of the form rather than a `@if` on the raw control value,
   * so the address fields and the notice that explains them cannot disagree
   * about which kind of device is being registered.
   */
  protected readonly isPull = signal(false);

  constructor() {
    // `sa-select`'s `(chosed)` fires on a USER pick and never on `patchValue`,
    // so the loaded row below sets this signal explicitly as well.
    this.form.controls.pullProtocol.valueChanges
      .pipe(takeUntilDestroyed())
      .subscribe((protocol) => this.isPull.set(!!protocol));

    if (this.isNew) return;

    this.loading.set(true);
    this.api
      .get(this.id)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (row) => {
          this.form.patchValue({
            deviceId: row.deviceId,
            name: row.name,
            location: row.location ?? '',
            notes: row.notes ?? '',
            pullProtocol: row.pullProtocol ?? '',
            ipAddress: row.ipAddress ?? '',
            port: row.port ?? null,
            username: row.username ?? '',
            // `password` is deliberately NOT patched: no read returns it, and
            // an empty one on save means "unchanged".
          });
          this.isPull.set(!!row.pullProtocol);
          this.loading.set(false);
        },
        error: () => this.loading.set(false),
      });
  }

  protected submit(): void {
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    const v = this.form.getRawValue();
    this.saving.set(true);
    this.problem.set('');

    if (!this.isNew) {
      // `apiKey` is deliberately not in this payload — see the class note.
      this.api
        .update(this.id, {
          deviceId: v.deviceId.trim(),
          name: v.name.trim(),
          location: v.location.trim(),
          notes: v.notes.trim(),
          ...this.pullFields(),
        })
        .pipe(takeUntilDestroyed(this.destroyRef))
        .subscribe({
          next: () => {
            this.saving.set(false);
            this.toaster.show({
              icon: 'check-mark',
              message: this.transloco.translate(
                'factory.attendanceDevices.saved',
              ),
              type: 'success',
            });
            this.dialogRef.close(true);
          },
          error: (error: unknown) => this.fail(error),
        });
      return;
    }

    const body: AttendanceDevicePayload = {
      deviceId: v.deviceId.trim(),
      name: v.name.trim(),
      location: v.location.trim(),
      notes: v.notes.trim(),
      ...this.pullFields(),
    };
    const supplied = v.apiKey.trim();
    if (supplied) body.apiKey = supplied;

    this.api
      .register(body)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (result) => {
          this.saving.set(false);
          this.toaster.show({
            icon: 'check-mark',
            message: this.transloco.translate(
              'factory.attendanceDevices.registered',
            ),
            type: 'success',
          });
          // Close WITH the key so the caller can reveal it — this is the only
          // moment it exists in clear.
          this.dialogRef.close(result.apiKey);
        },
        error: (error: unknown) => this.fail(error),
      });
  }

  /**
   * The address half of the payload, or nothing at all.
   *
   * Two rules live here, and both exist because of what the server does with a
   * value it is sent:
   *
   * - A device with no `pullProtocol` sends **`pullProtocol: undefined`** and
   *   none of the address fields — switching a terminal back to pushing has to
   *   actually clear the protocol, not leave a half-configured pull behind.
   * - An empty `password` is **omitted**, because the server reads a sent-empty
   *   one as "unchanged". The field always loads blank — no read returns it —
   *   so sending it as typed would erase a working credential every time
   *   somebody fixed a typo in the device's name.
   */
  private pullFields(): Partial<AttendanceDevicePayload> {
    const v = this.form.getRawValue();

    if (!v.pullProtocol) {
      return { pullProtocol: undefined, ipAddress: '', username: '' };
    }

    const password = v.password.trim();

    return {
      pullProtocol: v.pullProtocol,
      ipAddress: v.ipAddress.trim(),
      port: v.port ?? undefined,
      username: v.username.trim(),
      ...(password ? { password } : {}),
    };
  }

  private fail(error: unknown): void {
    this.saving.set(false);
    this.problem.set(
      error instanceof ApiValidationError && error.message
        ? error.message
        : this.transloco.translate('common.error'),
    );
  }

  protected cancel(): void {
    this.dialogRef.close(false);
  }
}
