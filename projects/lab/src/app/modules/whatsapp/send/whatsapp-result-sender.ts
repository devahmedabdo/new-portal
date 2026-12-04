import { Injectable, inject } from '@angular/core';
import { ReportOutput, VisitReport } from '@lab-shared/reports';
import { ConfirmService, ModalService } from '@space/ui-modal';
import { firstValueFrom, of } from 'rxjs';

import { VisitStatus } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { ReportsApi } from '../../reports/data-access/reports.api';
import { VisitSettingsService } from '../../../core/settings/visit-settings';
import { WhatsappSendAnswer } from '../data-access/whatsapp.models';
import { SendResultModal, SendResultModalData } from './send-result-modal';
import { resultSendMode } from './whatsapp-send.helpers';

export interface SendResultOptions {
  visitId: ObjectId;
  /**
   * The report already on screen — the report page's, which is exactly what its
   * Export PDF renders. Without one it is fetched the way Export PDF fetches it.
   */
  report?: VisitReport | null;
  /** Decides whether to ask first (`resultSendMode`). A cancelled visit opens nothing. */
  visitStatus?: VisitStatus | null;
  /** Send to this number rather than the patient's — a resend from the trail. */
  phone?: string | null;
  /**
   * Past the ten-minute duplicate check — the trail's **Send again**. A forced
   * resend repeats a send somebody already chose, so it does not ask about the
   * visit's status again.
   */
  force?: boolean;
}

/**
 * "Send result on WhatsApp", from anywhere a visit is shown (FRONTEND.md §3).
 *
 *   const answer = await sender.open({ visitId, report, visitStatus });
 *   if (answer) trail.refresh();
 *
 * Asks first when not every result is signed off, then opens the dialog with
 * the report — the one on screen, or `ReportsApi.visitReport()` without
 * `printMode`, as Export PDF reads it — and `ReportOutput.pdfBlob()`, which the
 * dialog calls only when the PDF is attached. So the file a patient receives is
 * the file Export PDF downloads, drawn by the same render.
 *
 * Resolves with the dialog's last send answer, or null when nothing was sent.
 */
@Injectable({ providedIn: 'root' })
export class WhatsappResultSender {
  private readonly reports = inject(ReportsApi);
  private readonly output = inject(ReportOutput);
  private readonly modals = inject(ModalService);
  private readonly confirm = inject(ConfirmService);
  private readonly visitSettings = inject(VisitSettingsService);

  async open(options: SendResultOptions): Promise<WhatsappSendAnswer | null> {
    // Where the laboratory sends before approval, the report carries the entered results too.
    const { whatsappBeforeApproval } = await firstValueFrom(this.visitSettings.whenLoaded());
    const mode = resultSendMode(options.visitStatus, whatsappBeforeApproval);
    if (mode === 'hidden') return null;
    if (mode === 'confirm' && !options.force) {
      // Nothing is requested until the answer: a plain question, no action to wait on.
      const ok = await this.confirm.ask({
        titleKey: 'lis.whatsapp.send.notReady.title',
        messageKey: 'lis.whatsapp.send.notReady.message',
        confirmKey: 'lis.whatsapp.send.notReady.confirm',
        color: 'warning',
        icon: 'whatsapp',
      });
      if (!ok) return null;
    }

    const data: SendResultModalData = {
      visitId: options.visitId,
      report: options.report ? of(options.report) : this.reports.visitReport(options.visitId, 0, null, whatsappBeforeApproval),
      pdf: (report) => this.output.pdfBlob(report),
      phone: options.phone ?? null,
      force: Boolean(options.force),
    };
    const ref = this.modals.open<SendResultModal, SendResultModalData, WhatsappSendAnswer | null>(
      SendResultModal,
      { data },
      'top',
    );
    return (await firstValueFrom(ref.closed, { defaultValue: null })) ?? null;
  }
}
