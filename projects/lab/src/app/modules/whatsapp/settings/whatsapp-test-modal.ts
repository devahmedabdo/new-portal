import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { ChangeDetectionStrategy, Component, DestroyRef, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import { applyServerErrors } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, ToastService } from '@space/ui';

import { WhatsappApi } from '../data-access/whatsapp.api';
import { WhatsappSendAnswer } from '../data-access/whatsapp.models';
import { isolate, normalizePhone, rememberTestPhone, serverFormError } from './whatsapp-settings.helpers';

export interface WhatsappTestModalData {
  /** The number to offer — the user's own when known, else the last one tested from this browser. */
  phone?: string | null;
}

/**
 * "Send a test message to…" (FRONTEND.md §2) — `POST /whatsapp/test`, which
 * proves the link end to end: the lab's number sends a short fixed text to the
 * number typed here.
 *
 * The answer is a 202 with the send-log row. The toast names the delivery
 * state it came back in (normally "queued"), and says plainly when the lab's
 * number is offline (`sessionConnected: false`) — the message then waits on the
 * gateway rather than failing, which reads as nothing having happened unless
 * somebody says so. The row is handed back to the page, which follows it to
 * ✓✓.
 */
@Component({
  selector: 'app-whatsapp-test-modal',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Btn, Alert],
  template: `
    <ng-container *transloco="let t">
      <sa-modal-shell [title]="t('lis.whatsapp.test.title')" size="sm" variant="top" [busy]="sending()">
        <p class="mb-4 text-sm text-ink-secondary">{{ t('lis.whatsapp.test.hint') }}</p>

        @if (serverError(); as message) {
          <sa-alert color="error" class="mb-4">{{ message }}</sa-alert>
        }

        <form [formGroup]="form" class="grid gap-4" (ngSubmit)="send()">
          <sa-control
            formControlName="phone"
            type="tel"
            autocomplete="tel"
            [required]="true"
            [label]="t('lis.whatsapp.test.phone')"
            [hint]="t('lis.whatsapp.test.phoneHint')"
          ></sa-control>
        </form>

        <div modalFooter class="flex gap-2">
          <sa-btn (clicked)="close()">{{ t('common.cancel') }}</sa-btn>
          <sa-btn variant="primary" icon="whatsapp" [loading]="sending()" [disabled]="form.invalid" (clicked)="send()">
            {{ t('lis.whatsapp.test.send') }}
          </sa-btn>
        </div>
      </sa-modal-shell>
    </ng-container>
  `,
})
export class WhatsappTestModal {
  private readonly api = inject(WhatsappApi);
  private readonly dialogRef = inject<DialogRef<WhatsappSendAnswer | null>>(DialogRef);
  private readonly data = inject<WhatsappTestModalData | null>(DIALOG_DATA, { optional: true });
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly destroyRef = inject(DestroyRef);

  protected readonly sending = signal(false);
  protected readonly serverError = signal<string | null>(null);

  protected readonly form = inject(NonNullableFormBuilder).group({
    phone: [this.data?.phone ?? '', Validators.required],
  });

  protected send(): void {
    if (this.sending()) return;
    const phone = normalizePhone(this.form.controls.phone.value);
    if (!phone) {
      this.form.markAllAsTouched();
      return;
    }
    this.sending.set(true);
    this.serverError.set(null);
    this.api
      .sendTest(phone)
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => {
          rememberTestPhone(phone);
          this.announce(answer, phone);
          this.dialogRef.close(answer);
        },
        error: (error: unknown) => {
          this.sending.set(false);
          // A 422 names the field: it goes under the number, where it can be fixed.
          if (error instanceof ApiValidationError) {
            applyServerErrors(this.form, error);
            // A key no field here carries lands on the form, which is not drawn.
            this.serverError.set(serverFormError(this.form.errors));
            return;
          }
          // Anything else is toasted by the interceptor as well; here it stays
          // with the number that was refused.
          this.serverError.set(
            error instanceof ApiError ? error.message : this.transloco.translate('common.error'),
          );
        },
      });
  }

  private announce(answer: WhatsappSendAnswer, phone: string): void {
    const offline = answer.sessionConnected === false;
    const message = this.transloco.translate(
      offline ? 'lis.whatsapp.test.sentOffline' : 'lis.whatsapp.test.sent',
      {
        phone: isolate(answer.phone || phone),
        status: this.transloco.translate(`lis.whatsapp.status.${answer.deliveryStatus}`),
      },
    );
    this.toaster.show({
      message,
      icon: offline ? 'circle-warning' : 'circle-check',
      type: offline ? 'warning' : 'success',
    });
  }

  protected close(): void {
    this.dialogRef.close(null);
  }
}
