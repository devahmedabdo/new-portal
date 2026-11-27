import { describe, expect, it } from 'vitest';

import {
  canResend,
  connectedPhone,
  DELIVERY_STATUSES,
  isDelivered,
  isPendingDelivery,
  isRead,
  latestMessage,
  messagePatient,
  messageSender,
  messageVisit,
  placeholderToken,
  refId,
  renderResultMessage,
  RESULT_MESSAGE_PLACEHOLDERS,
  resultMessageDate,
  WhatsappConnection,
  WhatsappMessageRow,
  WhatsappStatus,
  whatsappLinkState,
} from './whatsapp.models';
import { sendResultForm } from './whatsapp.api';

const SETTINGS = {
  enabled: true,
  resultMessage: 'مرحباً {{patientName}}',
  attachPdf: true,
  defaultCountryCode: '20',
};

function status(
  over: Partial<WhatsappStatus> = {},
  connection: Partial<WhatsappConnection> | null = {},
): WhatsappStatus {
  return {
    configured: true,
    enabled: true,
    linked: true,
    settings: SETTINGS,
    connection:
      connection === null
        ? null
        : {
            live: true,
            connectionStatus: 'open',
            qr: null,
            qrAt: null,
            pairingCode: null,
            openedAt: null,
            me: null,
            ...connection,
          },
    ...over,
  };
}

function row(over: Partial<WhatsappMessageRow> = {}): WhatsappMessageRow {
  return { _id: 'm1', kind: 'result', phone: '01001234567', deliveryStatus: 'queued', ...over };
}

describe('renderResultMessage — the server’s own substitution', () => {
  const values = { patientName: 'منى أحمد', visitCode: 'V-00001', labName: 'معمل المحور', date: '2026-09-27', resultLink: 'https://lab.example/r/x' };

  it('fills every placeholder the server knows', () => {
    const template = RESULT_MESSAGE_PLACEHOLDERS.map(placeholderToken).join(' | ');
    expect(renderResultMessage(template, values)).toBe('منى أحمد | V-00001 | معمل المحور | 2026-09-27 | https://lab.example/r/x');
  });

  it('allows spaces inside the braces, as the server does', () => {
    expect(renderResultMessage('{{ labName }}', values)).toBe('معمل المحور');
  });

  it('empties a placeholder with no value, or one the server does not know', () => {
    // The server writes `vars[k] ?? ''`: a preview that kept `{{foo}}` would
    // promise text the patient never receives.
    expect(renderResultMessage('[{{patientName}}][{{doctor}}]', {})).toBe('[][]');
    expect(renderResultMessage('{{visitCode}}', { visitCode: null })).toBe('');
  });

  it('keeps everything else, line breaks included', () => {
    expect(renderResultMessage('A\n{{visitCode}}\n{single}', values)).toBe('A\nV-00001\n{single}');
  });

  it('survives a missing template', () => {
    expect(renderResultMessage(null, values)).toBe('');
  });

  it('dates the message by the UTC calendar day, as the server does', () => {
    // 01:30 in Cairo (UTC+3 in summer) is still the previous day in UTC.
    expect(resultMessageDate('2026-09-27T22:30:00.000Z')).toBe('2026-09-27');
    expect(resultMessageDate('not a date')).toBe('');
  });

  it('writes insert-chip tokens in the server’s syntax', () => {
    expect(placeholderToken('patientName')).toBe('{{patientName}}');
  });
});

describe('delivery states', () => {
  it('lists exactly the server’s LabWhatsappStatus values', () => {
    expect([...DELIVERY_STATUSES]).toEqual([
      'queued', 'sent', 'delivered', 'read', 'played', 'failed', 'cancelled', 'revoked',
    ]);
  });

  it('treats only queued and sent as still on the way', () => {
    const pending = DELIVERY_STATUSES.filter((s) => isPendingDelivery(s));
    expect(pending).toEqual(['queued', 'sent']);
    expect(isPendingDelivery(undefined)).toBe(false);
  });

  it('counts read and played as read, and both as delivered', () => {
    expect(DELIVERY_STATUSES.filter((s) => isRead(s))).toEqual(['read', 'played']);
    expect(DELIVERY_STATUSES.filter((s) => isDelivered(s))).toEqual(['delivered', 'read', 'played']);
  });

  it('offers a resend on a failure only', () => {
    expect(DELIVERY_STATUSES.filter((s) => canResend(s))).toEqual(['failed']);
  });
});

describe('whatsappLinkState — the settings page’s table', () => {
  it('shows nothing but the unavailable panel on a server without a gateway', () => {
    expect(whatsappLinkState(status({ configured: false }, null))).toBe('unavailable');
    expect(whatsappLinkState(null)).toBe('unavailable');
  });

  it('offers to link a lab that has no number yet', () => {
    expect(whatsappLinkState(status({ linked: false }, null))).toBe('unlinked');
  });

  it('shows the QR while there is one to scan', () => {
    expect(whatsappLinkState(status({}, { connectionStatus: 'qr', qr: 'data:image/png;base64,AA' }))).toBe('qr');
  });

  it('spins between two QR codes rather than drawing an empty image', () => {
    expect(whatsappLinkState(status({}, { connectionStatus: 'qr', qr: null }))).toBe('connecting');
    expect(whatsappLinkState(status({}, { connectionStatus: 'connecting' }))).toBe('connecting');
  });

  it('is connected only when the gateway holds an open socket', () => {
    expect(whatsappLinkState(status({}, { connectionStatus: 'open' }))).toBe('open');
    // A restarted gateway leaves the stored status saying `open`.
    expect(whatsappLinkState(status({}, { connectionStatus: 'open', live: false }))).toBe('disconnected');
  });

  it('asks to link again after a disconnect or a logout from the phone', () => {
    expect(whatsappLinkState(status({}, { connectionStatus: 'disconnected' }))).toBe('disconnected');
    expect(whatsappLinkState(status({}, { connectionStatus: 'logged_out' }))).toBe('disconnected');
  });

  it('writes the linked number internationally', () => {
    expect(connectedPhone(status({}, { me: { phone: '201001234567', name: 'Lab' } }))).toBe('+201001234567');
    expect(connectedPhone(status({}, { me: null }))).toBeNull();
  });
});

describe('message references — populated on reads, ids on a send’s answer', () => {
  it('reads a populated patient, sender and visit', () => {
    const populated = row({
      patient: { _id: 'p1', name: 'منى أحمد', code: 'P-00001', phone: '010' },
      sentBy: { _id: 'u1', name: { ar: 'أحمد', en: 'Ahmed' }, username: 'ahmed' },
      visit: { _id: 'v1', code: 'V-00001' },
    });
    expect(messagePatient(populated)?.name).toBe('منى أحمد');
    expect(messageSender(populated)?.username).toBe('ahmed');
    expect(messageVisit(populated)?.code).toBe('V-00001');
    expect(refId(populated.patient)).toBe('p1');
  });

  it('gives null for a bare id and the id through refId', () => {
    const bare = row({ patient: 'p1', sentBy: 'u1', visit: 'v1' });
    expect(messagePatient(bare)).toBeNull();
    expect(messageSender(bare)).toBeNull();
    expect(messageVisit(bare)).toBeNull();
    expect(refId(bare.visit)).toBe('v1');
    expect(refId(null)).toBeNull();
  });

  it('finds the newest row without relying on the server’s order', () => {
    const rows = [
      row({ _id: 'a', createdAt: '2026-09-27T08:00:00.000Z' }),
      row({ _id: 'b', createdAt: '2026-09-27T09:00:00.000Z' }),
      row({ _id: 'c', createdAt: '2026-09-27T07:00:00.000Z' }),
    ];
    expect(latestMessage(rows)?._id).toBe('b');
    expect(latestMessage([])).toBeNull();
  });
});

describe('sendResultForm — the multipart body', () => {
  it('sends the file with its name, and only the fields that are set', () => {
    const file = new Blob(['%PDF-1.4'], { type: 'application/pdf' });
    const form = sendResultForm({ file, fileName: 'V-00001.pdf', phone: ' 01001234567 ', message: '', force: true });

    expect((form.get('file') as File).name).toBe('V-00001.pdf');
    expect(form.get('phone')).toBe('01001234567');
    // Empty means "the lab's wording" — the field is left out, not sent blank.
    expect(form.has('message')).toBe(false);
    // Multipart values are strings; the server reads "true".
    expect(form.get('force')).toBe('true');
  });

  it('sends a message alone when there is no file, and no force unless asked', () => {
    const form = sendResultForm({ message: 'مرحباً' });
    expect(form.has('file')).toBe(false);
    expect(form.get('message')).toBe('مرحباً');
    expect(form.has('force')).toBe(false);
    expect(form.has('phone')).toBe(false);
  });
});
