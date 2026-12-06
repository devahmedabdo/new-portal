/**
 * The platform's own WhatsApp number — `apps/admin/src/modules/whatsapp`
 * (FRONTEND.md there): its link, and the conversations with prospects.
 */
import type { LostReason, ProspectState } from '../../prospects/data-access/prospects.models';

export type ConnectionStatus = 'disconnected' | 'connecting' | 'qr' | 'open' | 'logged_out';

export interface WhatsappConnection {
  live: boolean;
  connectionStatus: ConnectionStatus;
  /** A PNG data URL while waiting for a scan. */
  qr: string | null;
  qrAt: string | null;
  pairingCode: string | null;
  openedAt: string | null;
  me: { jid: string; name: string | null; phone: string | null } | null;
}

export interface WhatsappStatus {
  configured: boolean;
  /** Why it is not: no key on this server, or no platform number on the gateway. */
  problem: 'no-key' | 'no-number' | null;
  connection: WhatsappConnection | null;
}

export interface PairingCode {
  code: string;
  phone: string;
  expiresInSeconds: number;
}

export interface ChatProspect {
  _id: string;
  name: string;
  labName: string | null;
  prospectState: ProspectState;
  lostReason: LostReason | null;
  nextFollowUpOn: string | null;
  channel: string;
}

export interface WhatsappChat {
  _id: string;
  jid: string;
  /** International digits, or null when WhatsApp keeps the number hidden. */
  phone: string | null;
  /** What they call themselves on WhatsApp. */
  name: string | null;
  unreadCount: number;
  lastMessageAt: string | null;
  lastMessageText: string | null;
  lastMessageDirection: 'inbound' | 'outbound' | null;
  /** Null: they never wrote to us. */
  lastInboundAt: string | null;
  prospect: ChatProspect | null;
  /** Set aside as not a prospect. */
  ignored: boolean;
}

export type SentBy = { kind: 'operator'; name: string } | { kind: 'phone' } | { kind: 'system' };

export interface WhatsappMessage {
  _id: string;
  direction: 'inbound' | 'outbound';
  type: string;
  text: string;
  media: { mimetype: string | null; fileName: string | null; voice: boolean } | null;
  location: { latitude: number; longitude: number; name: string | null } | null;
  status: string;
  error: string | null;
  at: string;
  sentBy: SentBy | null;
}

export interface Page<T> {
  data: T[];
  pagination?: { total?: number; page?: number; limit?: number; pages?: number };
}

/** Statuses a message of ours can be in, as ticks. */
export const PENDING_STATUSES = ['queued', 'sending', 'paused'];

/** The name a chat goes by: its prospect's, else theirs on WhatsApp, else the number. */
export function chatTitle(chat: Pick<WhatsappChat, 'prospect' | 'name' | 'phone'>): string {
  return chat.prospect?.name || chat.name || (chat.phone ? `+${chat.phone}` : '—');
}

/**
 * A number as WhatsApp reaches it: digits only, an Egyptian local number
 * (`01…`, eleven digits) given its country code — the prospects list's rule.
 */
export function whatsappDigits(phone: string | null | undefined): string {
  const digits = String(phone ?? '').replace(/\D/g, '');
  return digits.startsWith('01') && digits.length === 11 ? `2${digits}` : digits;
}

/** Newest-first pages merged into one conversation, oldest first, each message once (the latest copy wins). */
export function mergeMessages(current: readonly WhatsappMessage[], incoming: readonly WhatsappMessage[]): WhatsappMessage[] {
  const byId = new Map<string, WhatsappMessage>();
  for (const message of current) byId.set(message._id, message);
  for (const message of incoming) byId.set(message._id, message);
  return [...byId.values()].sort((a, b) => a.at.localeCompare(b.at) || a._id.localeCompare(b._id));
}

/**
 * A failed message's reason as the screen says it. The gateway stores
 * `whatsapp:<code>` when WhatsApp refused a message it had accepted — the lab
 * app's `whatsappFailureKey` words the same codes. Null for any other text: the
 * gateway's own words, shown as they are.
 */
export function whatsappFailureKey(error: string | null | undefined): { key: string; params: Record<string, string> } | null {
  const refused = /^whatsapp:([\w.-]{1,40})$/.exec(String(error ?? '').trim());
  if (!refused) return null;
  const code = refused[1];
  if (code === '463') return { key: 'portal.whatsapp.failure.firstMessage', params: {} };
  if (code === 'unknown') return { key: 'portal.whatsapp.failure.unknown', params: {} };
  return { key: 'portal.whatsapp.failure.code', params: { code } };
}
