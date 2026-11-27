import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NonNullableFormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';
import { TranslocoDirective, TranslocoService } from '@jsverse/transloco';
import { ApiError, ApiValidationError } from '@space/core-http';
import type { VisitReport } from '@lab-shared/reports';
import { applyServerErrors } from '@space/ui-form';
import { ModalShell } from '@space/ui-modal';
import { Alert, Btn, SaControl, Selection, ToastService } from '@space/ui';
import { Observable, forkJoin } from 'rxjs';

import { ObjectId } from '../../../core/models/lis.models';
import { WhatsappApi } from '../data-access/whatsapp.api';
import {
  MAX_PDF_BYTES,
  WhatsappSendAnswer,
  WhatsappStatus,
  renderResultMessage,
  withResultLink,
} from '../data-access/whatsapp.models';
import {
  isolate,
  normalizePhone,
  resultMessageValidator,
  serverFormError,
} from '../settings/whatsapp-settings.helpers';
import {
  editedMessage,
  isPhoneRefusal,
  refusalMessage,
  resultMessageValues,
  resultPdfName,
  sendAvailability,
  sentAtTime,
} from './whatsapp-send.helpers';

export interface SendResultModalData {
  visitId: ObjectId;
  /**
   * The report to send: the page's own when it has one loaded, or fetched the
   * way Export PDF fetches it (`ReportsApi.visitReport`, no `printMode`).
   */
  report: Observable<VisitReport>;
  /** The PDF Export PDF downloads, as a Blob. Called only when the PDF is attached. */
  pdf: (report: VisitReport) => Promise<Blob>;
  /** Send to this number rather than the patient's — a resend from the trail. */
  phone?: string | null;
  /** Send even though the same PDF went to the same number minutes ago — the trail's "Send again". */
  force?: boolean;
}

/** Why the dialog has no form to show. */
interface LoadFailure {
  /** `plan` — 402, the plan has no WhatsApp; `error` — anything else, with Retry. */
  kind: 'plan' | 'error';
  message: string;
}

/**
 * "Send the result on WhatsApp" (FRONTEND.md §3) — `POST
 * /whatsapp/visits/:visitId/send-result` with the report PDF and a message.
 *
 * It reads `GET /whatsapp/status` as it opens, beside the report. A server
 * with no WhatsApp, sending switched off, or no number linked each say so, with
 * the way to the settings, in place of a form that could only be refused.
 *
 * The phone is the patient's; the message is the lab's wording filled for this
 * visit exactly as the server fills it, and is SENT only when edited — so an
 * untouched message is the lab's own, rendered by the server. The PDF is
 * rendered at send time, and only when it is attached.
 *
 * The 202 answer decides what follows: a `duplicate` (the same PDF to the same
 * number within ten minutes — nothing new went) says when, and offers **Send
 * again** with `force`; `sessionConnected: false` (the lab's number is offline)
 * says the message waits, with the way to the settings; anything else is a
 * toast and the dialog closes. It closes with the last answer, so the page can
 * refresh its trail.
 */
@Component({
  selector: 'app-whatsapp-send-result-modal',
  templateUrl: './send-result-modal.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, ModalShell, SaControl, Selection, Btn, Alert],
})
export class SendResultModal {
  private readonly api = inject(WhatsappApi);
  private readonly dialogRef = inject<DialogRef<WhatsappSendAnswer | null>>(DialogRef);
  private readonly data = inject<SendResultModalData>(DIALOG_DATA);
  private readonly toaster = inject(ToastService);
  private readonly transloco = inject(TranslocoService);
  private readonly router = inject(Router);
  private readonly injector = inject(Injector);
  private readonly destroyRef = inject(DestroyRef);

  private readonly phoneField = viewChild('phoneField', { read: SaControl });

  protected readonly loading = signal(true);
  protected readonly failure = signal<LoadFailure | null>(null);
  protected readonly status = signal<WhatsappStatus | null>(null);
  protected readonly report = signal<VisitReport | null>(null);

  protected readonly sending = signal(false);
  protected readonly serverError = signal<string | null>(null);
  /** A 202 that sent nothing: the same PDF went to this number minutes ago. */
  protected readonly duplicate = signal<WhatsappSendAnswer | null>(null);
  /** A 202 while the lab's number is offline: sent, and waiting to leave. */
  protected readonly queued = signal<WhatsappSendAnswer | null>(null);

  protected readonly availability = computed(() => sendAvailability(this.status()));
  protected readonly attachPdf = computed(() => Boolean(this.status()?.settings?.attachPdf));
  protected readonly fileName = computed(() => {
    const report = this.report();
    return report ? resultPdfName(report) : '';
  });
  protected readonly duplicateTime = computed(() => sentAtTime(this.duplicate()?.createdAt));
  /** The shell's own error state: a load that failed for a reason worth retrying. */
  protected readonly loadError = computed(() => {
    const failure = this.failure();
    return failure?.kind === 'error' ? failure.message : null;
  });

  protected readonly form = inject(NonNullableFormBuilder).group({
    phone: ['', Validators.required],
    message: ['', resultMessageValidator],
    attach: [true],
  });

  /** The lab's wording for this visit, as pre-filled — what "edited" is measured against. */
  private prefilled = '';
  /** Rendered once, kept for **Send again**: the same document, byte for byte. */
  private pdf: Blob | null = null;
  private force = Boolean(this.data.force);
  /** The last answer, handed back on close. */
  private answer: WhatsappSendAnswer | null = null;

  constructor() {
    this.load();
  }

  protected load(): void {
    this.loading.set(true);
    this.failure.set(null);
    forkJoin({ status: this.api.status(), report: this.data.report })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: ({ status, report }) => {
          this.status.set(status);
          this.report.set(report);
          this.prefill(status, report);
          this.loading.set(false);
          if (!this.form.controls.phone.value) this.focusPhone();
        },
        error: (error: unknown) => {
          const message = refusalMessage(error, this.transloco.translate('common.loadError'));
          this.failure.set({ kind: error instanceof ApiError && error.status === 402 ? 'plan' : 'error', message });
          this.loading.set(false);
        },
      });
  }

  private prefill(status: WhatsappStatus, report: VisitReport): void {
    this.prefilled = withResultLink(
      renderResultMessage(status.settings?.resultMessage, resultMessageValues(report, this.transloco.getActiveLang())),
      status.settings?.resultMessage,
      report.access?.url,
    );
    this.form.reset({
      phone: normalizePhone(this.data.phone || report.patient?.phone || ''),
      message: this.prefilled,
      attach: true,
    });
  }

  protected async send(): Promise<void> {
    const report = this.report();
    if (this.sending() || !report) return;
    const phone = normalizePhone(this.form.controls.phone.value);
    if (!phone || this.form.invalid) {
      this.form.markAllAsTouched();
      if (!phone) this.focusPhone();
      return;
    }

    this.sending.set(true);
    this.serverError.set(null);

    let file: Blob | null = null;
    if (this.attachPdf() && this.form.controls.attach.value) {
      try {
        file = this.pdf ??= await this.data.pdf(report);
      } catch {
        this.fail(this.transloco.translate('lis.reports.pdfFailed'));
        return;
      }
      if (file.size > MAX_PDF_BYTES) {
        this.fail(this.transloco.translate('lis.whatsapp.send.pdfTooLarge'));
        return;
      }
    }

    this.api
      .sendResult(this.data.visitId, {
        file,
        fileName: file ? resultPdfName(report) : null,
        phone,
        message: editedMessage(this.form.controls.message.value, this.prefilled),
        force: this.force,
      })
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe({
        next: (answer) => this.answered(answer, phone),
        error: (error: unknown) => {
          // A 422 names the field: it goes under that field, where it can be fixed.
          if (error instanceof ApiValidationError) {
            this.sending.set(false);
            applyServerErrors(this.form, error);
            // A key no field here carries lands on the form itself, which this
            // dialog does not draw — and the interceptor never toasts a 422.
            this.serverError.set(serverFormError(this.form.errors));
            return;
          }
          this.fail(refusalMessage(error, this.transloco.translate('common.error')));
          if (isPhoneRefusal(error)) this.focusPhone();
        },
      });
  }

  /** **Send again** after a duplicate: the same call, forced. */
  protected sendAgain(): void {
    this.force = true;
    this.duplicate.set(null);
    void this.send();
  }

  private answered(answer: WhatsappSendAnswer, phone: string): void {
    this.sending.set(false);
    this.answer = answer;
    if (answer.duplicate) {
      this.duplicate.set(answer);
      return;
    }
    if (answer.sessionConnected === false) {
      this.queued.set(answer);
      return;
    }
    this.toaster.show({
      message: this.transloco.translate('lis.whatsapp.send.sent', {
        phone: isolate(answer.phone || phone),
        status: this.transloco.translate(`lis.whatsapp.status.${answer.deliveryStatus}`),
      }),
      icon: 'circle-check',
      type: 'success',
    });
    this.dialogRef.close(answer);
  }

  private fail(message: string): void {
    this.sending.set(false);
    this.serverError.set(message);
  }

  /** The cursor in the phone field — once it is drawn. */
  private focusPhone(): void {
    afterNextRender(() => this.phoneField()?.input()?.nativeElement?.focus?.(), { injector: this.injector });
  }

  protected openSettings(): void {
    this.dialogRef.close(this.answer);
    void this.router.navigateByUrl('/whatsapp');
  }

  protected close(): void {
    this.dialogRef.close(this.answer);
  }
}
