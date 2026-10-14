import { Injectable } from '@angular/core';
import { Observable } from 'rxjs';
import { LisResource } from '../../../core/services/lis-resource';
import { ObjectId } from '../../../core/models/lis.models';
import {
  PairingCodeAnswer,
  SendResultRequest,
  WhatsappMessageRow,
  WhatsappSendAnswer,
  WhatsappSettings,
  WhatsappSettingsPayload,
  WhatsappStatus,
} from './whatsapp.models';

/**
 * WhatsApp (API guide section 16) — the lab API's `/whatsapp` module. Every
 * call goes to the LAB API with the normal token; the gateway is the server's
 * business, and its key never reaches the browser.
 *
 * The resource path is the SEND LOG, so the inherited `list(query)` and
 * `get(id)` are `GET /whatsapp/messages` and `GET /whatsapp/messages/:id`, and
 * a log page wires it like any other list:
 *
 *   provideDataTable<WhatsappMessageRow>({ fetch: (q) => inject(WhatsappApi).list(q), … })
 *
 * The other inherited verbs (`create`, `update`, `remove`, `lookup`, …) have no
 * endpoint behind them and are never called.
 *
 * Gates, all re-checked server-side: plan feature `integrations.whatsapp`
 * (402 without it) and `whatsapp:view` (status, log), `whatsapp:create`
 * (send, test), `whatsapp:update` (settings), `whatsapp:command` (link, unlink).
 */
@Injectable({ providedIn: 'root' })
export class WhatsappApi extends LisResource<WhatsappMessageRow> {
  /** The module root, for every endpoint that is not the log. */
  static readonly BASE = 'whatsapp';
  static readonly PATH = `${WhatsappApi.BASE}/messages`;
  readonly path = WhatsappApi.PATH;

  // ----- status & link ----------------------------------------------------------

  /** Configured? Enabled? Linked? And the live connection, QR included. */
  status(): Observable<WhatsappStatus> {
    return this.api.get<WhatsappStatus>(`${WhatsappApi.BASE}/status`);
  }

  /**
   * Create the lab's number the first time, open it, and wait up to ~8 s for a
   * QR. Also switches sending ON. Answers like `status()`, normally with
   * `connection.qr` set.
   */
  connect(): Observable<WhatsappStatus> {
    return this.api.post<WhatsappStatus>(`${WhatsappApi.BASE}/connect`, {});
  }

  /** Link without scanning: the code is typed on the phone. Connects first if needed. */
  pairingCode(phone: string): Observable<PairingCodeAnswer> {
    return this.api.post<PairingCodeAnswer>(`${WhatsappApi.BASE}/pairing-code`, { phone });
  }

  /** Unlink the phone. The number stays reserved; `connect()` shows a new QR. Confirm first. */
  logout(): Observable<WhatsappStatus> {
    return this.api.post<WhatsappStatus>(`${WhatsappApi.BASE}/logout`, {});
  }

  // ----- settings -----------------------------------------------------------------

  /** Wording and switches. Every field optional; answers with the whole settings object. */
  updateSettings(payload: WhatsappSettingsPayload): Observable<WhatsappSettings> {
    return this.api.patch<WhatsappSettings>(`${WhatsappApi.BASE}/settings`, payload);
  }

  // ----- sending ------------------------------------------------------------------

  /** A test message to `phone` — 202 with the log row. */
  sendTest(phone: string): Observable<WhatsappSendAnswer> {
    return this.api.post<WhatsappSendAnswer>(`${WhatsappApi.BASE}/test`, { phone });
  }

  /**
   * Send a visit's result — 202 with the log row (`duplicate`,
   * `sessionConnected` included).
   *
   * Multipart, so the body is a `FormData` and NOT a JSON payload. Nothing sets
   * a Content-Type here, which is what lets the browser write the multipart
   * boundary itself; setting one by hand produces a request the server cannot
   * split into parts. Every field travels as a string, which is why `force` is
   * sent as `"true"` and only when set.
   *
   * The PDF must be the SAME document "Export PDF" produces — render it with
   * `ReportOutput` from the report fetched WITHOUT `printMode`, never a second way.
   */
  sendResult(visitId: ObjectId, request: SendResultRequest = {}): Observable<WhatsappSendAnswer> {
    return this.api.post<WhatsappSendAnswer>(
      `${WhatsappApi.BASE}/visits/${visitId}/send-result`,
      sendResultForm(request),
    );
  }

  // ----- the trail ----------------------------------------------------------------

  /** Every send for one visit, newest first — the ✓✓ trail. A plain array, not a page. */
  visitMessages(visitId: ObjectId): Observable<WhatsappMessageRow[]> {
    return this.api.get<WhatsappMessageRow[]>(`${WhatsappApi.BASE}/visits/${visitId}/messages`);
  }
}

/**
 * The multipart body of a send. Exported for its spec: what goes into a
 * `FormData` cannot be seen from the request once it leaves.
 *
 * Blank strings are left out rather than sent empty — an empty `phone` would
 * still fall back server-side, but an empty `message` is the lab's wording and
 * the absence of the field says so plainly.
 *
 * Without a `fileName` the part goes as the browser's default (`blob`), which
 * the server replaces with `<visit code>.pdf`. The server accepts the part as a
 * PDF by its type (`application/pdf`, what jsPDF's `output('blob')` carries) or
 * a `.pdf` name, and then checks the `%PDF` magic number either way.
 */
export function sendResultForm(request: SendResultRequest): FormData {
  const form = new FormData();
  if (request.file) {
    const name = request.fileName?.trim();
    if (name) form.append('file', request.file, name);
    else form.append('file', request.file);
  }
  const phone = request.phone?.trim();
  if (phone) form.append('phone', phone);
  const message = request.message?.trim();
  if (message) form.append('message', message);
  if (request.force) form.append('force', 'true');
  return form;
}
