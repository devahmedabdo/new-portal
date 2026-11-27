import { LocalizedText } from '@space/core-translate';
import { EntityMeta, ObjectId } from '../../../core/models/lis.models';

/**
 * The lab's WhatsApp integration (API guide section 16, and the screen-by-screen
 * guide in `apps/tenant/src/modules/whatsapp/FRONTEND.md`).
 *
 * Every name and union below is taken from the SERVER, not only the doc:
 * `whatsapp.service.ts` (what the lab API answers), `lab-whatsapp.schema.ts`
 * (`LabWhatsappSetting`, `LabWhatsappMessage`, `LabWhatsappStatus`), and the
 * gateway's `WaConnectionManager.snapshot()` / `WaConnectionStatus`, which the
 * lab API relays untouched as `connection`. The dashboard never calls the
 * gateway itself.
 *
 * The status columns are `connectionStatus` and `deliveryStatus` — never
 * `status`, which is the soft-delete column everywhere else on the server. A
 * row type that "tidies" either into `status` compiles and reads `undefined`.
 */

// ----- connection -------------------------------------------------------------

/**
 * What the gateway last observed of the lab's number (`WaConnectionStatus`).
 *
 *   disconnected  never started, or stopped on purpose
 *   connecting    a socket is opening
 *   qr            waiting for a phone to scan the QR (or type a pairing code)
 *   open          linked and online — the only state a message leaves in
 *   logged_out    the phone removed this device; only a new scan brings it back
 */
export const CONNECTION_STATUSES = [
  'disconnected',
  'connecting',
  'qr',
  'open',
  'logged_out',
] as const;
export type WhatsappConnectionStatus = (typeof CONNECTION_STATUSES)[number];

/** The linked account, once a phone has scanned. `phone` is digits only. */
export interface WhatsappMe {
  jid?: string;
  lid?: string;
  name?: string;
  phone?: string;
}

/**
 * The gateway's LIVE view of the number (`LiveSnapshot`).
 *
 * `live` says whether the gateway process is actually holding a socket for it.
 * `connectionStatus` falls back to the STORED value when it is not — and a
 * gateway that restarted leaves that saying `open` — so a screen must read the
 * two together (see `whatsappLinkState()`).
 */
export interface WhatsappConnection {
  live: boolean;
  connectionStatus: WhatsappConnectionStatus;
  /** A PNG data URL while waiting for a scan — bind it straight to `<img [src]>`. Null otherwise. */
  qr: string | null;
  /** When the current QR was drawn; it rotates about every 20 s. */
  qrAt: string | null;
  /** `ABCD-EFGH` after a pairing-code request, until the link opens. */
  pairingCode: string | null;
  openedAt: string | null;
  me: WhatsappMe | null;
}

// ----- settings ---------------------------------------------------------------

/** How result messages are worded and sent (`LabWhatsappSetting`, minus the session key). */
export interface WhatsappSettings {
  /** Master switch. Off blocks every send; the link itself is kept. */
  enabled: boolean;
  /** Placeholders: see `RESULT_MESSAGE_PLACEHOLDERS`. */
  resultMessage: string;
  /** Off → the message goes alone even when the dashboard uploads a PDF. */
  attachPdf: boolean;
  /** Completes national numbers (`010…` → `2010…`). 1–4 digits, default `20`. */
  defaultCountryCode: string;
}

/** `PATCH /whatsapp/settings` — every field optional; answered with `WhatsappSettings`. */
export type WhatsappSettingsPayload = Partial<WhatsappSettings>;

/** `resultMessage` is trimmed and must be 1–3000 characters (server Zod schema). */
export const RESULT_MESSAGE_MAX_LENGTH = 3000;

/** `defaultCountryCode` must match this (server Zod schema: `/^\d{1,4}$/`). */
export const COUNTRY_CODE_PATTERN = /^\d{1,4}$/;

/** What the server stores when a lab has written no wording of its own (`DEFAULT_RESULT_MESSAGE`). */
export const DEFAULT_RESULT_MESSAGE =
  'مرحباً {{patientName}}،\nنتائج تحاليلك (زيارة رقم {{visitCode}}) جاهزة ومرفقة بهذه الرسالة.\n{{labName}}';

// ----- status -----------------------------------------------------------------

/**
 * `GET /whatsapp/status` — one read draws the whole settings page. `connect`
 * and `logout` answer with the same shape.
 *
 * `connection` is null until the lab first links a number, and whenever the
 * server has no gateway configured.
 */
export interface WhatsappStatus {
  /** False → WhatsApp is not available on this server at all ("contact support"). */
  configured: boolean;
  enabled: boolean;
  /** The lab has a number on the gateway (it may still be offline). */
  linked: boolean;
  settings: WhatsappSettings;
  connection: WhatsappConnection | null;
}

/**
 * What the settings page should draw — the FRONTEND.md §2 table, as one value.
 *
 *   unavailable   `configured: false` — the "not available, contact support" panel, nothing else
 *   unlinked      no number yet — the empty state and **Link WhatsApp number**
 *   qr            a QR to scan (`connection.qr`) — poll `/status` every 3 s
 *   connecting    a socket is opening, or a QR is about to be drawn — spinner
 *   open          connected as `connection.me` — **Send test**, **Unlink**
 *   disconnected  `disconnected` / `logged_out`, or a gateway no longer holding
 *                 the socket — "not connected" and **Link again** (`connect`)
 */
export type WhatsappLinkState =
  | 'unavailable'
  | 'unlinked'
  | 'qr'
  | 'connecting'
  | 'open'
  | 'disconnected';

export function whatsappLinkState(status: WhatsappStatus | null | undefined): WhatsappLinkState {
  if (!status?.configured) return 'unavailable';
  const connection = status.connection;
  if (!status.linked || !connection) return 'unlinked';
  // A stored `open` from a gateway that restarted is not a connection.
  if (!connection.live) return 'disconnected';
  switch (connection.connectionStatus) {
    case 'open':
      return 'open';
    case 'qr':
      // Between two codes there is a moment with none to show.
      return connection.qr ? 'qr' : 'connecting';
    case 'connecting':
      return 'connecting';
    default:
      return 'disconnected';
  }
}

/** `+201001234567` for the linked account, or null before a phone has scanned. */
export function connectedPhone(status: WhatsappStatus | null | undefined): string | null {
  const phone = status?.connection?.me?.phone?.replace(/\D+/g, '');
  return phone ? `+${phone}` : null;
}

/** The QR rotates about every 20 s; FRONTEND.md asks for a `/status` poll this often while one is shown. */
export const QR_POLL_INTERVAL_MS = 3000;

// ----- pairing code -----------------------------------------------------------

/** `POST /whatsapp/pairing-code` body. National (`010…`) or international. */
export interface PairingCodeRequest {
  phone: string;
}

/** `POST /whatsapp/pairing-code` answer — the gateway's, relayed. */
export interface PairingCodeAnswer {
  /** `ABCD-EFGH` — typed on the phone under "Link with phone number instead". */
  code: string;
  /** The number it was issued for, digits only, country code included. */
  phone: string;
  /** 160 today. */
  expiresInSeconds: number;
}

// ----- messages ---------------------------------------------------------------

/**
 * A send's delivery, as WhatsApp reports it (`LabWhatsappStatus`).
 *
 *   queued → sent (✓) → delivered (✓✓) → read / played (blue ✓✓)
 *   or failed · cancelled · revoked
 *
 * Receipts only move FORWARD on the server: a late `delivered` never demotes a
 * `read`, and a `failed` never overwrites a delivered message.
 */
export const DELIVERY_STATUSES = [
  'queued',
  'sent',
  'delivered',
  'read',
  'played',
  'failed',
  'cancelled',
  'revoked',
] as const;
export type WhatsappDeliveryStatus = (typeof DELIVERY_STATUSES)[number];

/** `result` — a visit's report; `test` — the settings page's test message. */
/** `sign_in`: a patient's code to see their results online — its text logged with the code masked. */
export const MESSAGE_KINDS = ['result', 'test', 'sign_in'] as const;
export type WhatsappMessageKind = (typeof MESSAGE_KINDS)[number];

/** Still on its way — the only states worth re-fetching a trail for. */
export function isPendingDelivery(status: WhatsappDeliveryStatus | null | undefined): boolean {
  return status === 'queued' || status === 'sent';
}

/** It reached the phone (✓✓, grey or blue). */
export function isDelivered(status: WhatsappDeliveryStatus | null | undefined): boolean {
  return status === 'delivered' || status === 'read' || status === 'played';
}

/** Opened (a document read, a voice note played) — the blue ✓✓. */
export function isRead(status: WhatsappDeliveryStatus | null | undefined): boolean {
  return status === 'read' || status === 'played';
}

/** A failed send is the one FRONTEND.md offers **Send again** (`force=true`) on. */
export function canResend(status: WhatsappDeliveryStatus | null | undefined): boolean {
  return status === 'failed';
}

/** Re-fetch a visit's trail this often while any row `isPendingDelivery()`… */
export const TRAIL_POLL_INTERVAL_MS = 15_000;
/** …and give up after this long. There is no socket for receipts. */
export const TRAIL_POLL_LIMIT_MS = 5 * 60_000;

/** A patient as the log populates it (`name code phone`). A patient's name is ONE string. */
export interface WhatsappMessagePatient {
  _id: ObjectId;
  name: string;
  code: string;
  phone?: string | null;
}

/** Whoever pressed send, as the log populates it (`name username`). A user's name IS bilingual. */
export interface WhatsappMessageSender {
  _id: ObjectId;
  name?: LocalizedText | null;
  username: string;
}

/** The server does not populate `visit` today; typed as a union in case it starts to. */
export interface WhatsappMessageVisit {
  _id: ObjectId;
  code?: string;
}

/**
 * One row of the send log (`LabWhatsappMessage`).
 *
 * `patient` and `sentBy` arrive POPULATED on every read (`/messages`,
 * `/messages/:id`, `/visits/:id/messages`) and as bare ids on the 202 answer
 * of a send. Read them through `messagePatient()` / `messageSender()` rather
 * than assuming either.
 */
export interface WhatsappMessageRow extends EntityMeta {
  visit?: ObjectId | WhatsappMessageVisit | null;
  patient?: ObjectId | WhatsappMessagePatient | null;
  kind: WhatsappMessageKind;
  /** As typed or as stored on the patient — `010…` or `+20…`. */
  phone: string;
  /** The message exactly as sent, placeholders filled. */
  text?: string | null;
  fileName?: string | null;
  deliveryStatus: WhatsappDeliveryStatus;
  gatewayMessageId?: string | null;
  /** Why a `failed` row failed (≤ 500 characters, already in words). */
  error?: string | null;
  sentBy?: ObjectId | WhatsappMessageSender | null;
  sentAt?: string | null;
  deliveredAt?: string | null;
  readAt?: string | null;
  failedAt?: string | null;
}

/**
 * The 202 answer of `POST /whatsapp/test` and `…/send-result`: the log row,
 * plus two facts about THIS send.
 */
export interface WhatsappSendAnswer extends WhatsappMessageRow {
  /**
   * True → the same PDF went to the same number within the last 10 minutes and
   * NOTHING new was sent; this is the earlier row. Offer "Already sent at
   * HH:mm" and **Send again**, which repeats the call with `force: true`.
   */
  duplicate: boolean;
  /**
   * False → the lab's number is offline; the message is queued and leaves when
   * it reconnects. Null when the gateway did not say. Absent on a duplicate.
   */
  sessionConnected?: boolean | null;
}

/** The window inside which a repeat send is treated as the same send (`DUPLICATE_WINDOW_MS`). */
export const DUPLICATE_WINDOW_MINUTES = 10;

/** The largest PDF the server accepts by default (`whatsappClient.maxPdfBytes`). */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** `POST /whatsapp/test` body. */
export interface SendTestRequest {
  phone: string;
}

/**
 * `POST /whatsapp/visits/:visitId/send-result` — `multipart/form-data`, built
 * by `WhatsappApi.sendResult()`.
 */
export interface SendResultRequest {
  /** The report PDF (≤ 10 MB). Omit to send the message alone. */
  file?: Blob | null;
  /** The file's name in the chat; defaults to `<visit code>.pdf` server-side. */
  fileName?: string | null;
  /** Another number than the patient's (a parent, a doctor). */
  phone?: string | null;
  /** Replaces the lab's wording for this one send; placeholders still work. Empty = the lab's wording. */
  message?: string | null;
  /** Send again even though the same PDF went to the same number minutes ago. */
  force?: boolean;
}

/** The log's filterable columns (`allowed_filter_fields`); anything else is dropped server-side. */
export const MESSAGE_FILTER_FIELDS = [
  'visit',
  'patient',
  'kind',
  'deliveryStatus',
  'createdAt',
] as const;

// ----- accessors --------------------------------------------------------------

type HasMessageRefs = Pick<WhatsappMessageRow, 'patient' | 'sentBy' | 'visit'>;

/** The populated patient, or null when the row carries only an id (or none). */
export function messagePatient(
  row: HasMessageRefs | null | undefined,
): WhatsappMessagePatient | null {
  const value = row?.patient;
  return value && typeof value !== 'string' ? value : null;
}

/** The populated sender, or null when the row carries only an id (or none). */
export function messageSender(
  row: HasMessageRefs | null | undefined,
): WhatsappMessageSender | null {
  const value = row?.sentBy;
  return value && typeof value !== 'string' ? value : null;
}

/** The populated visit, or null when the row carries only an id (or none). */
export function messageVisit(row: HasMessageRefs | null | undefined): WhatsappMessageVisit | null {
  const value = row?.visit;
  return value && typeof value !== 'string' ? value : null;
}

/** The id behind a reference, populated or not. */
export function refId(value: ObjectId | { _id: ObjectId } | null | undefined): ObjectId | null {
  if (!value) return null;
  return typeof value === 'string' ? value : (value._id ?? null);
}

/** The newest row of a trail. The server sorts newest first; this does not rely on it. */
export function latestMessage<T extends Pick<WhatsappMessageRow, 'createdAt'>>(
  rows: readonly T[] | null | undefined,
): T | null {
  let latest: T | null = null;
  for (const row of rows ?? []) {
    if (!latest || (row.createdAt ?? '') > (latest.createdAt ?? '')) latest = row;
  }
  return latest;
}

// ----- the result message -----------------------------------------------------

/** What a result message may say, written `{{name}}` in the wording. */
export const RESULT_MESSAGE_PLACEHOLDERS = ['patientName', 'visitCode', 'labName', 'date', 'resultLink'] as const;
export type ResultMessagePlaceholder = (typeof RESULT_MESSAGE_PLACEHOLDERS)[number];

/** `{{patientName}}` — what an insert-chip types into the wording. */
export function placeholderToken(name: ResultMessagePlaceholder): string {
  return `{{${name}}}`;
}

/**
 * The server's own substitution (`render()` in whatsapp.service.ts), for the
 * settings page's live preview and the send dialog's pre-filled text.
 *
 * Identical on purpose, down to the edge cases: spaces inside the braces are
 * allowed (`{{ labName }}`), and a placeholder with no value — or one the server
 * does not know — becomes the empty string rather than staying as typed. A
 * preview that kept `{{foo}}` would promise text the patient never receives.
 */
export function renderResultMessage(
  template: string | null | undefined,
  values: Partial<Record<ResultMessagePlaceholder, string | null | undefined>>,
): string {
  const vars = values as Record<string, string | null | undefined>;
  return (template ?? '').replace(/\{\{\s*(\w+)\s*\}\}/g, (_match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? (vars[key] ?? '') : '',
  );
}

/**
 * The patient's link (`{{resultLink}}`) where the wording does not place it:
 * on a last line of its own — the server's `withResultLink()`, so the dialog
 * shows the message the patient gets. Wording that already carries the link,
 * placed or typed, is left as it is.
 */
export function withResultLink(rendered: string, wording: string | null | undefined, link: string | null | undefined): string {
  if (!link || /\{\{\s*resultLink\s*\}\}/.test(wording ?? '') || rendered.includes(link)) return rendered;
  return `${rendered.trimEnd()}\n\n🔗 ${link}`;
}

/**
 * `{{date}}` exactly as the server fills it: the visit's `createdAt` as a UTC
 * calendar date (`toISOString().slice(0, 10)`). Not the local date — a visit
 * registered at 01:00 in Cairo is the previous day's in the message, and the
 * preview must say so too.
 */
export function resultMessageDate(createdAt: string | Date | null | undefined): string {
  const date = createdAt ? new Date(createdAt) : new Date();
  return Number.isNaN(date.getTime()) ? '' : date.toISOString().slice(0, 10);
}

/**
 * A failed message's reason as the screens say it: the gateway stores
 * `whatsapp:<code>` when WhatsApp refused a message it had accepted (the lab
 * API's `whatsapp-failure.ts` words the same codes for the bell). Null for any
 * other text — the gateway's own words, shown as they are.
 */
export function whatsappFailureKey(error: string | null | undefined): { key: string; params: Record<string, string> } | null {
  const refused = /^whatsapp:([\w.-]{1,40})$/.exec(String(error ?? '').trim());
  if (!refused) return null;
  const code = refused[1];
  if (code === '463') return { key: 'lis.whatsapp.failure.firstMessage', params: {} };
  if (code === 'unknown') return { key: 'lis.whatsapp.failure.unknown', params: {} };
  return { key: 'lis.whatsapp.failure.code', params: { code } };
}
