import { formatDate } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { ApiError } from '@space/core-http';
import type { VisitReport } from '@lab-shared/reports';

import { VisitStatus } from '../../../core/models/lis.enums';
import {
  ResultMessagePlaceholder,
  WhatsappStatus,
  resultMessageDate,
  whatsappLinkState,
} from '../data-access/whatsapp.models';

/**
 * Pure helpers behind "Send result on WhatsApp" (FRONTEND.md §3): the button's
 * rule, the dialog's pre-filled text, and how it reads the server's answers.
 */

// ----- the button -----------------------------------------------------------------

/**
 * How a visit's send button behaves (FRONTEND.md §3):
 *
 *   ready    `completed` / `delivered` — every result is signed off; send straight away
 *   confirm  any other status — the report holds only the VERIFIED results, so ask first
 *   hidden   `cancelled` — the server refuses it (`waVisitCancelled`)
 *
 * An unknown status asks first: sending an incomplete report by mistake is the
 * failure worth a question.
 *
 * `beforeApproval` — the laboratory sends results before they are approved
 * (visit settings: `whatsappBeforeApproval`), so the report carries the entered
 * ones too: `in_progress` sends straight away. Before anything is entered it
 * still asks — that report would be empty.
 */
export type ResultSendMode = 'ready' | 'confirm' | 'hidden';

export function resultSendMode(status: VisitStatus | string | null | undefined, beforeApproval = false): ResultSendMode {
  if (status === 'cancelled') return 'hidden';
  if (status === 'completed' || status === 'delivered') return 'ready';
  if (beforeApproval && status === 'in_progress') return 'ready';
  return 'confirm';
}

// ----- the dialog -------------------------------------------------------------------

/**
 * What the dialog can do, from `GET /whatsapp/status`:
 *
 *   unavailable  not configured on this server — "contact support"
 *   disabled     sending switched off in the settings (the server answers `waNotEnabled`)
 *   unlinked     no number linked yet (the same refusal)
 *   offline      linked but not connected right now — a send is QUEUED until it reconnects
 *   ready        linked and connected
 *
 * The first three show a notice and a link to the settings in place of the form.
 */
export type SendAvailability = 'unavailable' | 'disabled' | 'unlinked' | 'offline' | 'ready';

export function sendAvailability(status: WhatsappStatus | null | undefined): SendAvailability {
  if (!status?.configured) return 'unavailable';
  // The server's `ready()`: `enabled` and a session key, or `waNotEnabled`.
  if (!status.enabled) return 'disabled';
  const link = whatsappLinkState(status);
  if (link === 'unlinked') return 'unlinked';
  return link === 'open' ? 'ready' : 'offline';
}

/**
 * The placeholders' values for one visit, as `sendResult()` fills them on the
 * server: the patient's name (one string), the visit code, the lab's name in the
 * request's language (`x-lang`, which is the active language), and the visit's
 * UTC calendar date.
 */
export function resultMessageValues(
  report: VisitReport,
  lang: string,
): Record<ResultMessagePlaceholder, string> {
  const lab = report.lab;
  // `lab.name` is English falling back to Arabic; `nameAr` the Arabic when set.
  const labName = (lang === 'ar' ? lab?.nameAr || lab?.name : lab?.name || lab?.nameAr) ?? '';
  return {
    patientName: report.patient?.name ?? '',
    visitCode: report.visit?.code ?? '',
    labName,
    date: resultMessageDate(report.visit?.createdAt),
    // The patient's link to these results online, as the report carries it.
    resultLink: report.access?.url ?? '',
  };
}

/**
 * The attachment's name in the chat — `V-00001.pdf`, which is also what the
 * server falls back to (`pdfName()`), so the dialog names the file the patient
 * receives.
 */
export function resultPdfName(report: VisitReport): string {
  const code = (report.visit?.code || 'report').replace(/[^\w.\- ]+/g, '').trim() || 'report';
  return `${code}.pdf`;
}

/**
 * Whether the message was edited: only then is it sent, so the lab's own
 * wording — filled by the server — goes otherwise. Compared trimmed, as the
 * server trims it.
 */
export function editedMessage(value: string | null | undefined, prefilled: string): string | null {
  const text = (value ?? '').trim();
  return text && text !== prefilled.trim() ? text : null;
}

/** `09:41` — when a duplicate's first send went out, in local time and Latin digits. */
export function sentAtTime(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? '' : formatDate(date, 'HH:mm', 'en-US');
}

/**
 * A refusal about the NUMBER — "this patient has no phone" (`waPatientNoPhone`),
 * or a number the gateway cannot read — which the dialog answers by putting the
 * cursor in the phone field. The server's 400s carry only a translated message,
 * so it is read from the words, in both languages.
 */
export function isPhoneRefusal(error: unknown): boolean {
  const status =
    error instanceof ApiError ? error.status : error instanceof HttpErrorResponse ? error.status : 0;
  if (status !== 400) return false;
  const message = error instanceof Error ? error.message : '';
  return /phone|هاتف/i.test(message);
}

/** The server's words for a refusal, or `fallback`. */
export function refusalMessage(error: unknown, fallback: string): string {
  return (error instanceof ApiError && error.message.trim()) || fallback;
}
