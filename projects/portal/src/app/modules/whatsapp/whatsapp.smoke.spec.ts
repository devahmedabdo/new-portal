import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiError } from '@space/core-http';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { WhatsappCountsService } from '../../core/errors/whatsapp-counts.service';
import { ProspectsApi } from '../prospects/data-access/prospects.api';
import { ProspectRow } from '../prospects/data-access/prospects.models';
import { WhatsappApi } from './data-access/whatsapp.api';
import { chatTitle, mergeMessages, WhatsappChat, whatsappDigits, whatsappFailureKey, WhatsappMessage, WhatsappStatus } from './data-access/whatsapp.models';
import { WhatsappInboxPage } from './inbox/whatsapp-inbox-page';
import { WhatsappSettingsPage } from './settings/whatsapp-settings-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALL = { has: () => true, hasAny: () => true, hasAll: () => true };
const without = (code: string) => ({
  has: (c: string) => c !== code,
  hasAny: (codes: string[]) => codes.some((c) => c !== code),
  hasAll: (codes: string[]) => !codes.includes(code),
});

const status = (connectionStatus: string | null, extra: Partial<NonNullable<WhatsappStatus['connection']>> = {}): WhatsappStatus => ({
  configured: true,
  problem: null,
  connection: connectionStatus
    ? { live: true, connectionStatus: connectionStatus as never, qr: null, qrAt: null, pairingCode: null, openedAt: null, me: null, ...extra }
    : null,
});

const chat: WhatsappChat = {
  _id: 'c1',
  jid: '201114345007@s.whatsapp.net',
  phone: '201114345007',
  name: 'Mona',
  unreadCount: 2,
  lastMessageAt: '2026-12-06T08:00:00.000Z',
  lastMessageText: 'السعر كام؟',
  lastMessageDirection: 'inbound',
  lastInboundAt: '2026-12-06T08:00:00.000Z',
  prospect: { _id: 'p1', name: 'د. منى', labName: 'معمل الشفاء', prospectState: 'replied', lostReason: null, nextFollowUpOn: null, channel: 'facebook_group' },
  ignored: false,
};

const stranger: WhatsappChat = { ...chat, _id: 'c2', jid: '966500000000@s.whatsapp.net', phone: '966500000000', name: null, unreadCount: 0, prospect: null, ignored: true };

const message = (id: string, over: Partial<WhatsappMessage> = {}): WhatsappMessage => ({
  _id: id,
  direction: 'inbound',
  type: 'text',
  text: 'السعر كام؟',
  media: null,
  location: null,
  status: 'received',
  error: null,
  at: '2026-12-06T08:00:00.000Z',
  sentBy: null,
  ...over,
});

const prospect: ProspectRow = {
  _id: 'p1',
  name: 'د. منى',
  profileUrl: null,
  phone: '01114345007',
  labName: 'معمل الشفاء',
  role: 'owner',
  country: 'EG',
  city: null,
  channel: 'facebook_group',
  group: null,
  pitch: null,
  currentSystem: 'excel',
  edition: 'online',
  prospectState: 'replied',
  nextFollowUpOn: null,
  createdAt: '2026-11-25T09:00:00.000Z',
} as unknown as ProspectRow;

function configure(api: Partial<WhatsappApi>, opts: { prospects?: Partial<ProspectsApi>; query?: Record<string, string>; perms?: object } = {}) {
  TestBed.resetTestingModule();
  const providers: unknown[] = [
    provideZonelessChangeDetection(),
    ...provideSpaceUiTesting(),
    provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
    provideRouter([]),
    { provide: PermissionsService, useValue: opts.perms ?? ALL },
    { provide: WhatsappApi, useValue: api },
    { provide: ProspectsApi, useValue: opts.prospects ?? {} },
    { provide: WhatsappCountsService, useValue: { refresh: vi.fn(), watch: vi.fn(), unread: () => 0 } },
  ];
  if (opts.query) {
    providers.push({ provide: ActivatedRoute, useValue: { queryParamMap: of(convertToParamMap(opts.query)), snapshot: { queryParamMap: convertToParamMap(opts.query) } } });
  }
  TestBed.configureTestingModule({ providers: providers as never[] });
}

/**
 * Submits the real `<form>` as the browser would, and says whether Angular took it. A
 * submit nobody prevents is the browser's: the page reloads and nothing is sent.
 */
function submit(form: Element | null): boolean {
  expect(form, 'the form').toBeTruthy();
  const event = new Event('submit', { bubbles: true, cancelable: true });
  form!.dispatchEvent(event);
  return event.defaultPrevented;
}

async function render<T>(component: Type<T>) {
  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, el: fixture.nativeElement as HTMLElement, page: fixture.componentInstance as unknown as Record<string, any> };
}

describe('WhatsApp settings — smoke', () => {
  it('says the server has no WhatsApp set up', async () => {
    configure({ status: () => of({ configured: false, problem: 'no-key', connection: null } as WhatsappStatus) });
    const { el } = await render(WhatsappSettingsPage);
    expect(el.querySelector('[data-whatsapp-settings]')?.getAttribute('data-view')).toBe('unconfigured');
    expect(el.querySelector('[data-whatsapp-unconfigured]')).toBeTruthy();
  });

  it('links the number: Link, then the QR to scan', async () => {
    const connect = vi.fn(() => of(status('qr', { qr: 'data:image/png;base64,AAAA' })));
    configure({ status: () => of(status('disconnected')), connect });
    const { fixture, el } = await render(WhatsappSettingsPage);
    expect(el.querySelector('[data-whatsapp-settings]')?.getAttribute('data-view')).toBe('unlinked');
    (el.querySelector('[data-whatsapp-connect] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(connect).toHaveBeenCalled();
    expect(el.querySelector('[data-whatsapp-qr]')?.getAttribute('src')).toBe('data:image/png;base64,AAAA');
    fixture.destroy();
  });

  it('asks the phone for a pairing code instead, and shows it', async () => {
    const pairingCode = vi.fn(() => of({ code: 'ABCD-1234', phone: '201114345007', expiresInSeconds: 160 }));
    configure({ status: () => of(status('connecting')), pairingCode });
    const { fixture, el, page } = await render(WhatsappSettingsPage);
    (el.querySelector('[data-whatsapp-by-code]') as HTMLButtonElement).click();
    fixture.detectChanges();
    page['pairingPhone'].setValue('01114345007');
    expect(submit(el.querySelector('[data-whatsapp-pairing]'))).toBe(true);
    fixture.detectChanges();
    expect(pairingCode).toHaveBeenCalledWith('01114345007');
    expect(el.querySelector('[data-whatsapp-pairing-code]')?.textContent).toContain('ABCD-1234');
    fixture.destroy();
  });

  it('linked: the number, a test message, and unlinking after asking', async () => {
    const logout = vi.fn(() => of(null));
    const test = vi.fn(() => of({ messageId: 'm1', status: 'queued' }));
    configure({ status: () => of(status('open', { me: { jid: 'x', name: 'Space Lab', phone: '201000000000' } })), logout, test } as never);
    const ask = vi.fn(async (options: { action: () => unknown }) => {
      await options.action();
      return true;
    });
    TestBed.overrideProvider(ConfirmService, { useValue: { ask } });
    const { fixture, el, page } = await render(WhatsappSettingsPage);
    expect(el.querySelector('[data-whatsapp-me]')?.textContent).toContain('+201000000000');
    expect(el.querySelector('[data-whatsapp-test]')).toBeTruthy();
    page['testPhone'].setValue('01114345007');
    // The form itself, as Send submits it: it used to reload the page and send nothing.
    expect(submit(el.querySelector('[data-whatsapp-test]'))).toBe(true);
    expect(test).toHaveBeenCalledWith('01114345007');
    (el.querySelector('[data-whatsapp-unlink] button') as HTMLButtonElement).click();
    await fixture.whenStable();
    expect(ask).toHaveBeenCalledWith(expect.objectContaining({ titleKey: 'portal.whatsapp.settings.unlinkTitle', color: 'error' }));
    expect(logout).toHaveBeenCalled();
  });

  it('offers no unlink and no test to an operator who may only look', async () => {
    configure({ status: () => of(status('open')) }, { perms: { has: (c: string) => c === 'whatsapp:view', hasAny: (c: string[]) => c.includes('whatsapp:view'), hasAll: () => false } });
    const { el } = await render(WhatsappSettingsPage);
    expect(el.querySelector('[data-whatsapp-open]')).toBeTruthy();
    expect(el.querySelector('[data-whatsapp-unlink]')).toBeNull();
    expect(el.querySelector('[data-whatsapp-test]')).toBeNull();
  });
});

function inboxApi(over: Partial<WhatsappApi> = {}): Partial<WhatsappApi> {
  return {
    chats: vi.fn(() => of({ data: [chat, stranger], pagination: { total: 2 } })),
    chat: vi.fn((id: string) => of(id === 'c1' ? chat : stranger)),
    chatByPhone: vi.fn(() => of({ chat: null })),
    messages: vi.fn(() =>
      of({
        data: [
          message('m2', { direction: 'outbound', text: 'أهلاً د. منى', status: 'read', at: '2026-12-06T08:05:00.000Z', sentBy: { kind: 'operator', name: 'instinct' } }),
          message('m1'),
        ],
        pagination: { pages: 1 },
      }),
    ),
    markRead: vi.fn(() => of(null)),
    reply: vi.fn((_id: string, text: string) => of(message('m3', { direction: 'outbound', text, status: 'queued', at: '2026-12-06T08:10:00.000Z' }))),
    sendTo: vi.fn(() => of(message('m9', { direction: 'outbound', status: 'queued' }))),
    ...over,
  } as Partial<WhatsappApi>;
}

describe('WhatsApp conversations — smoke', () => {
  it('lists the chats: who, the last words, unread, and where they stand', async () => {
    configure(inboxApi());
    const { fixture, el } = await render(WhatsappInboxPage);
    expect(el.querySelectorAll('[data-chat-row]').length).toBe(2);
    expect(el.querySelector('[data-chat-row][data-unread="2"]')?.textContent).toContain('د. منى');
    expect(el.textContent).toContain('portal.prospects.states.replied');
    expect(el.textContent).toContain('portal.whatsapp.inbox.setAside');
    expect(el.querySelector('[data-no-chat]')).toBeTruthy();
    fixture.destroy();
  });

  it('opens one: its messages, who sent ours, read on opening, and the prospect beside it', async () => {
    const api = inboxApi();
    const get = vi.fn(() => of(prospect));
    configure(api, { prospects: { get } as never, query: { chat: 'c1' } });
    const { fixture, el } = await render(WhatsappInboxPage);
    expect(el.querySelector('[data-conversation-title]')?.textContent).toContain('د. منى');
    const messages = el.querySelectorAll('[data-message]');
    expect(messages.length).toBe(2);
    // Oldest first: theirs, then our answer.
    expect(messages[0].getAttribute('data-direction')).toBe('inbound');
    expect(messages[1].querySelector('[data-sent-by]')?.textContent).toContain('instinct');
    expect(api.markRead).toHaveBeenCalledWith('c1');
    expect(get).toHaveBeenCalledWith('p1');
    expect(el.querySelector('[data-prospect-card] [data-card-state]')).toBeTruthy();
    expect(el.querySelector('[data-composer]')).toBeTruthy();
    fixture.destroy();
  });

  it('answers from the composer', async () => {
    const api = inboxApi();
    configure(api, { prospects: { get: () => of(prospect) } as never, query: { chat: 'c1' } });
    const { fixture, el, page } = await render(WhatsappInboxPage);
    page['composer'].setValue('  الباقة الأونلاين 500 جنيه في الشهر  ');
    expect(submit(el.querySelector('[data-composer]'))).toBe(true);
    fixture.detectChanges();
    expect(api.reply).toHaveBeenCalledWith('c1', 'الباقة الأونلاين 500 جنيه في الشهر');
    expect(el.querySelectorAll('[data-message]').length).toBe(3);
    expect(page['composer'].value).toBe('');
    fixture.destroy();
  });

  it('a refusal on the card needs its reason; the card sends only its own fields', async () => {
    const update = vi.fn((_id: string, body: Record<string, unknown>) => of({ ...prospect, ...body } as ProspectRow));
    configure(inboxApi(), { prospects: { get: () => of(prospect), update } as never, query: { chat: 'c1' } });
    const { fixture, el, page } = await render(WhatsappInboxPage);
    page['card'].patchValue({ prospectState: 'lost' });
    fixture.detectChanges();
    expect(el.querySelector('[data-card-reason]')).toBeTruthy();
    expect(el.querySelector('[data-card-follow-up]')).toBeNull();
    page['saveCard']();
    fixture.detectChanges();
    expect(update).not.toHaveBeenCalled();
    expect(el.querySelector('[data-card-error]')).toBeTruthy();
    page['card'].patchValue({ lostReason: 'price', lostDetail: 'غالي عليه' });
    page['saveCard']();
    expect(update).toHaveBeenCalledWith('p1', {
      name: 'د. منى',
      labName: 'معمل الشفاء',
      prospectState: 'lost',
      lostReason: 'price',
      lostDetail: 'غالي عليه',
      nextFollowUpOn: null,
      note: null,
    });
    fixture.destroy();
  });

  it('opened from a prospect with no chat yet: a first message to their number', async () => {
    const api = inboxApi();
    configure(api, { query: { phone: '01114345007', name: 'د. منى' } });
    const { fixture, el, page } = await render(WhatsappInboxPage);
    expect(api.chatByPhone).toHaveBeenCalledWith('201114345007');
    expect(el.querySelector('[data-first-message]')).toBeTruthy();
    expect(el.querySelector('[data-conversation-title]')?.textContent).toContain('د. منى');
    page['composer'].setValue('مساء الخير يا دكتورة');
    page['send']();
    expect(api.sendTo).toHaveBeenCalledWith('201114345007', 'مساء الخير يا دكتورة');
    fixture.destroy();
  });

  it('says why a message of ours failed', async () => {
    const api = inboxApi({
      messages: vi.fn(() => of({ data: [message('m5', { direction: 'outbound', status: 'failed', error: 'whatsapp:463' })], pagination: { pages: 1 } })) as never,
    });
    configure(api, { prospects: { get: () => of(prospect) } as never, query: { chat: 'c1' } });
    const { fixture, el } = await render(WhatsappInboxPage);
    expect(el.querySelector('[data-message-error]')?.textContent).toContain('portal.whatsapp.failure.firstMessage');
    fixture.destroy();
  });

  it('says so when the platform has no WhatsApp, instead of an empty list', async () => {
    configure(inboxApi({ chats: vi.fn(() => throwError(() => new ApiError('not configured', 503))) as never }));
    const { el } = await render(WhatsappInboxPage);
    expect(el.querySelector('[data-whatsapp-unavailable]')).toBeTruthy();
    expect(el.querySelector('[data-whatsapp-inbox]')).toBeNull();
  });

  it('an operator who may only read gets no composer', async () => {
    configure(inboxApi(), { prospects: { get: () => of(prospect) } as never, query: { chat: 'c1' }, perms: without('whatsapp:create') });
    const { fixture, el } = await render(WhatsappInboxPage);
    expect(el.querySelectorAll('[data-message]').length).toBe(2);
    expect(el.querySelector('[data-composer]')).toBeNull();
    fixture.destroy();
  });
});

describe('the WhatsApp models', () => {
  it('a local Egyptian number is reached as 20…; others keep their digits', () => {
    expect(whatsappDigits('01114345007')).toBe('201114345007');
    expect(whatsappDigits('+966 50 000 0000')).toBe('966500000000');
    expect(whatsappDigits(null)).toBe('');
  });

  it('a chat goes by its prospect, else its WhatsApp name, else its number', () => {
    expect(chatTitle(chat)).toBe('د. منى');
    expect(chatTitle({ ...chat, prospect: null })).toBe('Mona');
    expect(chatTitle(stranger)).toBe('+966500000000');
  });

  it('merges pages into one conversation, oldest first, each message once', () => {
    const merged = mergeMessages([message('a', { at: '2026-12-06T08:00:00Z' }), message('b', { at: '2026-12-06T08:01:00Z', status: 'sent' })], [
      message('b', { at: '2026-12-06T08:01:00Z', status: 'read' }),
      message('c', { at: '2026-12-06T07:59:00Z' }),
    ]);
    expect(merged.map((m) => m._id)).toEqual(['c', 'a', 'b']);
    expect(merged[2].status).toBe('read');
  });

  it("words WhatsApp's refusal codes, and leaves the gateway's own text alone", () => {
    expect(whatsappFailureKey('whatsapp:463')?.key).toBe('portal.whatsapp.failure.firstMessage');
    expect(whatsappFailureKey('whatsapp:unknown')?.key).toBe('portal.whatsapp.failure.unknown');
    expect(whatsappFailureKey('whatsapp:131049')).toEqual({ key: 'portal.whatsapp.failure.code', params: { code: '131049' } });
    expect(whatsappFailureKey('Connection Closed')).toBeNull();
    expect(whatsappFailureKey(null)).toBeNull();
  });
});

describe('the WhatsApp words', () => {
  it('are in both bundles', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const w = bundle['portal']?.['whatsapp'];
      expect(w?.['settings']?.['title']).toBeTruthy();
      expect(w['inbox']['title']).toBeTruthy();
      for (const key of ['queued', 'sent', 'delivered', 'read']) expect(w['status'][key], key).toBeTruthy();
      for (const key of ['image', 'voice', 'audio', 'video', 'file']) expect(w['inbox']['media'][key], key).toBeTruthy();
      for (const key of ['firstMessage', 'unknown', 'code']) expect(w['failure'][key], key).toBeTruthy();
      expect(w['settings']['codeFor']).toContain('{{phone}}');
      expect(bundle['portal']['prospects']['whatsappChat']).toBeTruthy();
    }
  });
});
