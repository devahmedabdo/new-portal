import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, ToastService } from '@space/ui';

export interface DeviceKeyModalData {
  apiKey: string;
}

/**
 * Hand over a device key.
 *
 * THIS IS THE ONLY PLACE THE KEY EVER EXISTS IN CLEAR. The server stores a hash,
 * no read returns it, and there is no way to look it up again — so this modal is
 * built to be copied from, and closing it is a deliberate act rather than the
 * easiest thing to do by accident.
 *
 * It is shown rather than emailed or hidden behind a reveal because it is not a
 * user credential: a device key grants exactly one capability, pushing punches,
 * and carries no principal and no permissions. Whoever registered the terminal
 * is the person who has to type it into the terminal.
 */
@Component({
  selector: 'app-device-key-modal',
  templateUrl: './device-key-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoDirective, ModalShell, Btn, Alert],
})
export class DeviceKeyModal {
  protected readonly apiKey = inject<DeviceKeyModalData>(DIALOG_DATA).apiKey;
  protected readonly copied = signal(false);

  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly dialogRef = inject(DialogRef);

  /**
   * `navigator.clipboard` needs a secure context, which an on-site ERP served
   * over plain HTTP on a LAN is not — so a failure is expected rather than
   * exceptional, and the key stays selectable on screen either way.
   */
  protected async copy(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.apiKey);
      this.copied.set(true);
      this.toaster.show({
        icon: 'check-mark',
        message: this.transloco.translate('factory.attendanceDevices.keyCopied'),
        type: 'success',
      });
    } catch {
      this.toaster.show({
        icon: 'circle-error',
        message: this.transloco.translate('factory.attendanceDevices.copyFailed'),
        type: 'warning',
      });
    }
  }

  protected close(): void {
    this.dialogRef.close(true);
  }
}
