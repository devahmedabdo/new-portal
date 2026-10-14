import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal, Type } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ToastService } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { ConfirmOptions, ConfirmService } from '@space/ui-modal';
import { EMPTY, firstValueFrom, from, map, of, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AuthService } from '../../../core/auth/auth.service';
import { errorInterceptor } from '../../../core/http/error.interceptor';
import { PERM } from '../../../core/permissions/perm-keys';
import {
  DEFAULT_RESULT_MESSAGE,
  QR_POLL_INTERVAL_MS,
  WhatsappConnection,
  WhatsappSettings,
  WhatsappStatus,
} from '../data-access/whatsapp.models';
import { WhatsappPairingPanel } from './whatsapp-pairing-panel';
import { WhatsappSettingsPage } from './whatsapp-settings-page';
import { countdownLabel, isolate, normalizePhone, settingsPayload } from './whatsapp-settings.helpers';
import { WhatsappTestModal } from './whatsapp-test-modal';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const QR = 'data:image/png;base64,iVBORw0KGgo=';

const SETTINGS: WhatsappSettings = {
  enabled: true,
  resultMessage: DEFAULT_RESULT_MESSAGE,
  attachPdf: true,
  defaultCountryCode: '20',
};

function connection(patch: Partial<WhatsappConnection>): WhatsappConnection {
  return {
    live: true,
    connectionStatus: 'open',
    qr: null,
    qrAt: null,
    pairingCode: null,
    openedAt: null,
    me: null,
    ...patch,
  };
}

function status(patch: Partial<WhatsappStatus> = {}): WhatsappStatus {
  return { configured: true, enabled: true, linked: true, settings: SETTINGS, connection: null, ...patch };
}

const STATES: Record<string, WhatsappStatus> = {
  unlinked: status({ linked: false }),
  qr: status({ connection: connection({ connectionStatus: 'qr', qr: QR, qrAt: '2026-09-27T08:00:00.000Z' }) }),
  connecting: status({ connection: connection({ connectionStatus: 'connecting' }) }),
  open: status({
    connection: connection({
      connectionStatus: 'open',
      openedAt: '2026-09-27T08:00:00.000Z',
      me: { name: 'Al-Mehwar Lab', phone: '201001234567' },
    }),
  }),
  disconnected: status({ connection: connection({ connectionStatus: 'disconnected' }) }),
  loggedOut: status({ connection: connection({ connectionStatus: 'logged_out' }) }),
};

function configure(options: { perms?: string[] | 'all'; extra?: unknown[] } = {}): void {
  const perms = options.perms ?? 'all';
  const has = (key: string) => perms === 'all' || perms.includes(key);
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      // The real interceptor: the page reads a 402 / 503 / 422 the way the app delivers them.
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      {
        provide: PermissionsService,
        useValue: { has, hasAny: (keys: string[]) => keys.some(has), hasAll: (keys: string[]) => keys.every(has) },
      },
      {
        provide: AuthService,
        useValue: {
          tenantInfo: signal({ _id: 't1', code: 'almehwar', logo: null, name: { ar: 'معمل المحور', en: 'Almehwar Lab' } }),
          user: signal(null),
        },
      },
      ...(options.extra ?? []),
    ] as never[],
  });
}

type Page = {
  store: { dirty(): boolean; save(): void };
  form: {
    get(path: string): {
      value: unknown;
      disabled: boolean;
      errors: Record<string, unknown> | null;
      setValue(value: unknown): void;
    } | null;
    disabled: boolean;
  };
  refresh(): void;
  connect(): void;
  unlink(): Promise<void>;
  showPairing(): void;
  insertPlaceholder(name: string): void;
};

function statusRequests(http: HttpTestingController): TestRequest[] {
  return http.match((req) => req.method === 'GET' && req.url.endsWith('/whatsapp/status'));
}

/** Render the page and answer its first `/status` read. */
function render(answer: WhatsappStatus | { error: number; message?: string }, options?: Parameters<typeof configure>[0]) {
  configure(options);
  const fixture = TestBed.createComponent(WhatsappSettingsPage);
  fixture.detectChanges();
  const http = TestBed.inject(HttpTestingController);
  const [request] = statusRequests(http);
  expect(request, 'the page reads /whatsapp/status on open').toBeTruthy();
  if ('error' in answer) {
    request.flush(
      { success: false, message: answer.message ?? `failed ${answer.error}` },
      { status: answer.error, statusText: 'Error' },
    );
  } else {
    request.flush(answer);
  }
  fixture.detectChanges();
  const host = fixture.nativeElement as HTMLElement;
  return { fixture, http, host, page: fixture.componentInstance as unknown as Page };
}

function linkState(host: HTMLElement): string | null {
  return host.querySelector('[data-link-state]')?.getAttribute('data-link-state') ?? null;
}

/** The label of every button on screen — keys, under the echo loader. */
function buttons(host: HTMLElement): string[] {
  return [...host.querySelectorAll('sa-btn')].map((button) => button.textContent?.trim() ?? '');
}

afterEach(() => {
  vi.useRealTimers();
});

describe('the WhatsApp settings page renders every state', () => {
  it('shows a spinner before the status arrives', () => {
    configure();
    const fixture = TestBed.createComponent(WhatsappSettingsPage);
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-loading]')).not.toBeNull();
  });

  it('says WhatsApp is not available when the server has no gateway (configured: false)', () => {
    const { host } = render(status({ configured: false, linked: false }));
    expect(host.querySelector('[data-panel="not-configured"]')).not.toBeNull();
    expect(host.textContent).toContain('lis.whatsapp.settings.unavailable.title');
    // Nothing else applies — no link buttons, no form.
    expect(host.querySelector('[data-link-state]')).toBeNull();
    expect(host.querySelector('[data-settings-form]')).toBeNull();
  });

  it('says WhatsApp is not available on a 503, with the server’s words and a retry', () => {
    const { host } = render({ error: 503, message: 'WhatsApp is not configured' });
    expect(host.querySelector('[data-panel="unavailable"]')).not.toBeNull();
    expect(host.textContent).toContain('WhatsApp is not configured');
    expect(host.textContent).toContain('common.retry');
  });

  it('says the plan does not include WhatsApp on a 402', () => {
    const { host } = render({ error: 402, message: 'Not in your plan' });
    expect(host.querySelector('[data-panel="plan"]')).not.toBeNull();
    expect(host.textContent).toContain('lis.whatsapp.settings.plan.title');
    expect(host.textContent).toContain('Not in your plan');
  });

  it('shows any other failure with a retry that reads again', () => {
    const { host, http, page, fixture } = render({ error: 500, message: 'Boom' });
    expect(host.querySelector('[data-panel="error"]')).not.toBeNull();
    page.refresh();
    statusRequests(http)[0].flush(STATES['unlinked']);
    fixture.detectChanges();
    expect(linkState(host)).toBe('unlinked');
  });

  it('offers to link a number when none is linked', () => {
    const { host } = render(STATES['unlinked']);
    expect(linkState(host)).toBe('unlinked');
    expect(host.textContent).toContain('lis.whatsapp.settings.link');
    expect(host.textContent).toContain('lis.whatsapp.settings.pairingInstead');
    // The wording is still editable before a number is linked.
    expect(host.querySelector('[data-settings-form]')).not.toBeNull();
  });

  it('draws the QR as an image, with the steps and the phone-number alternative', () => {
    const { host } = render(STATES['qr']);
    expect(linkState(host)).toBe('qr');
    expect(host.querySelector('img[data-qr]')?.getAttribute('src')).toBe(QR);
    expect(host.textContent).toContain('lis.whatsapp.settings.qr.steps.scan');
    expect(host.textContent).toContain('lis.whatsapp.settings.pairingInstead');
  });

  it('shows a spinner while connecting', () => {
    const { host } = render(STATES['connecting']);
    expect(linkState(host)).toBe('connecting');
    expect(host.querySelector('[data-link-state] sa-loading')).not.toBeNull();
  });

  it('shows the linked number and name, with Send test and Unlink, when open', () => {
    const { host } = render(STATES['open']);
    expect(linkState(host)).toBe('open');
    const phone = host.querySelector('[data-phone]');
    expect(phone?.tagName).toBe('BDI');
    expect(phone?.textContent?.trim()).toBe('+201001234567');
    expect(host.textContent).toContain('Al-Mehwar Lab');
    expect(host.textContent).toContain('lis.whatsapp.settings.sendTest');
    expect(host.textContent).toContain('lis.whatsapp.settings.unlink');
    expect(host.querySelector('[data-sending-off]')).toBeNull();
  });

  it('warns when the number is open but sending is switched off', () => {
    const { host } = render({ ...STATES['open'], enabled: false, settings: { ...SETTINGS, enabled: false } });
    expect(host.querySelector('[data-sending-off]')).not.toBeNull();
  });

  it('says "not connected" with Link again when disconnected', () => {
    const { host } = render(STATES['disconnected']);
    expect(linkState(host)).toBe('disconnected');
    expect(host.textContent).toContain('lis.whatsapp.settings.disconnected.title');
    expect(host.textContent).toContain('lis.whatsapp.settings.linkAgain');
  });

  it('says the phone removed the device when logged out', () => {
    const { host } = render(STATES['loggedOut']);
    expect(linkState(host)).toBe('disconnected');
    expect(host.textContent).toContain('lis.whatsapp.settings.disconnected.loggedOut');
  });

  it('treats a stored "open" from a gateway that is not holding the socket as disconnected', () => {
    const { host } = render(status({ connection: connection({ live: false, connectionStatus: 'open' }) }));
    expect(linkState(host)).toBe('disconnected');
  });

  it('opens the pairing panel in place of the QR', () => {
    const { host, page, fixture } = render(STATES['qr']);
    page.showPairing();
    fixture.detectChanges();
    expect(linkState(host)).toBe('pairing');
    expect(host.querySelector('app-whatsapp-pairing-panel')).not.toBeNull();
  });
});

describe('what the page offers without permissions', () => {
  it('is read-only without whatsapp:update, and hides link commands without whatsapp:command', () => {
    const { host, page } = render(STATES['unlinked'], { perms: [PERM.whatsappView] });
    expect(host.querySelector('[data-read-only]')).not.toBeNull();
    expect(host.querySelector('[data-save-bar]')).toBeNull();
    expect(page.form.disabled).toBe(true);
    expect(buttons(host)).not.toContain('lis.whatsapp.settings.link');
    expect(buttons(host)).not.toContain('lis.whatsapp.settings.pairingInstead');
    expect(host.textContent).toContain('lis.whatsapp.settings.noCommandPermission');
    // Placeholder chips write into the text — none without update.
    expect(host.querySelector('[data-placeholder]')).toBeNull();
  });

  it('hides Send test without whatsapp:create and Unlink without whatsapp:command', () => {
    const { host } = render(STATES['open'], { perms: [PERM.whatsappView, PERM.whatsappUpdate] });
    expect(buttons(host)).not.toContain('lis.whatsapp.settings.sendTest');
    expect(buttons(host)).not.toContain('lis.whatsapp.settings.unlink');
    // …while the form stays editable.
    expect(host.querySelector('[data-save-bar]')).not.toBeNull();
  });
});

describe('watching a link', () => {
  function renderWithFakeTimers(first: WhatsappStatus) {
    vi.useFakeTimers();
    return render(first);
  }

  it('polls /status every 3 s while a QR is shown, never two at once', () => {
    const { http, fixture, host } = renderWithFakeTimers(STATES['qr']);
    expect(statusRequests(http)).toHaveLength(0);

    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS - 1);
    expect(statusRequests(http)).toHaveLength(0);
    vi.advanceTimersByTime(1);
    const polls = statusRequests(http);
    expect(polls).toHaveLength(1);

    // While that read is unanswered, nothing else is scheduled.
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 3);
    expect(statusRequests(http)).toHaveLength(0);

    // A rotated QR replaces the image.
    const rotated = 'data:image/png;base64,ROTATED=';
    polls[0].flush(status({ connection: connection({ connectionStatus: 'qr', qr: rotated }) }));
    fixture.detectChanges();
    expect(host.querySelector('img[data-qr]')?.getAttribute('src')).toBe(rotated);
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    expect(statusRequests(http)).toHaveLength(1);
  });

  it('stops on open, with a success toast', () => {
    const { http, fixture, host } = renderWithFakeTimers(STATES['qr']);
    const toast = vi.spyOn(TestBed.inject(ToastService), 'show').mockImplementation(() => undefined);

    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    statusRequests(http)[0].flush(STATES['open']);
    fixture.detectChanges();

    expect(linkState(host)).toBe('open');
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 5);
    expect(statusRequests(http)).toHaveLength(0);
  });

  it('stops when the QR goes away unscanned, and says the code expired', () => {
    const { http, fixture, host } = renderWithFakeTimers(STATES['qr']);

    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    statusRequests(http)[0].flush(STATES['disconnected']);
    fixture.detectChanges();

    expect(host.querySelector('[data-expired]')).not.toBeNull();
    expect(host.textContent).toContain('lis.whatsapp.settings.linkAgain');
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 5);
    expect(statusRequests(http)).toHaveLength(0);
  });

  it('polls while connecting too', () => {
    const { http } = renderWithFakeTimers(STATES['connecting']);
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    expect(statusRequests(http)).toHaveLength(1);
  });

  it('does not poll a number that is open, unlinked or disconnected', () => {
    for (const state of ['open', 'unlinked', 'disconnected']) {
      const { http } = renderWithFakeTimers(STATES[state]);
      vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 3);
      expect(statusRequests(http), state).toHaveLength(0);
      vi.useRealTimers();
    }
  });

  it('stops polling when the page is left', () => {
    const { http, fixture } = renderWithFakeTimers(STATES['qr']);
    fixture.destroy();
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 10);
    expect(statusRequests(http)).toHaveLength(0);
  });

  it('abandons an in-flight read when the page is left', () => {
    const { http, fixture } = renderWithFakeTimers(STATES['qr']);
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    const [poll] = statusRequests(http);
    fixture.destroy();
    expect(poll.cancelled).toBe(true);
  });

  it('links: POST /connect, then watches the QR it answers with', () => {
    const { http, fixture, host, page } = renderWithFakeTimers(STATES['unlinked']);
    page.connect();
    const request = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/whatsapp/connect'));
    // No poll may run over a command.
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS * 2);
    expect(statusRequests(http)).toHaveLength(0);

    request.flush(STATES['qr']);
    fixture.detectChanges();
    expect(linkState(host)).toBe('qr');
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    expect(statusRequests(http)).toHaveLength(1);
  });
});

describe('unlinking', () => {
  it('asks first, lets the dialog own the request, and redraws from the answer', async () => {
    const asked: ConfirmOptions[] = [];
    const ask = vi.fn(async (options: ConfirmOptions) => {
      asked.push(options);
      return firstValueFrom(from(options.action!()).pipe(map(() => true)));
    });
    const { http, fixture, host, page } = render(STATES['open'], {
      extra: [{ provide: ConfirmService, useValue: { ask } }],
    });
    vi.spyOn(TestBed.inject(ToastService), 'show').mockImplementation(() => undefined);

    const done = page.unlink();
    expect(asked[0]?.action, 'the confirm dialog runs the request, so it shows the wait').toBeTypeOf('function');
    http
      .expectOne((req) => req.method === 'POST' && req.url.endsWith('/whatsapp/logout'))
      .flush(status({ connection: connection({ connectionStatus: 'disconnected' }) }));
    await done;
    fixture.detectChanges();
    expect(linkState(host)).toBe('disconnected');
  });

  it('sends nothing when the confirm is dismissed', async () => {
    const { http, page } = render(STATES['open'], {
      extra: [{ provide: ConfirmService, useValue: { ask: vi.fn(async () => false) } }],
    });
    await page.unlink();
    expect(http.match((req) => req.url.endsWith('/whatsapp/logout'))).toHaveLength(0);
  });
});

describe('the settings form', () => {
  it('is seeded from the status and opens clean', () => {
    const { page, host } = render(STATES['open']);
    expect(page.form.get('defaultCountryCode')?.value).toBe('20');
    expect(page.form.get('resultMessage')?.value).toBe(DEFAULT_RESULT_MESSAGE);
    expect(page.store.dirty()).toBe(false);
    // The preview fills the placeholders the way the server does, with the lab's real name.
    const preview = host.querySelector('[data-preview-text]')?.textContent ?? '';
    expect(preview).toContain('lis.whatsapp.settings.sample.patientName');
    expect(preview).toContain('V-00001');
    expect(preview).toContain('معمل المحور');
    expect(preview).not.toContain('{{');
    expect(host.querySelector('[data-preview-attachment]')).not.toBeNull();
  });

  it('saves only what changed, trimmed, and takes the server’s answer as the clean state', async () => {
    const { page, http, fixture } = render(STATES['open']);
    page.form.get('resultMessage')?.setValue('  Hello {{patientName}}  ');
    expect(page.store.dirty()).toBe(true);
    page.store.save();

    const request = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/whatsapp/settings'));
    expect(request.request.body).toEqual({ resultMessage: 'Hello {{patientName}}' });
    request.flush({ ...SETTINGS, resultMessage: 'Hello {{patientName}}' });
    await fixture.whenStable();

    expect(page.form.get('resultMessage')?.value).toBe('Hello {{patientName}}');
    expect(page.store.dirty()).toBe(false);
  });

  it('refuses a country code the server would refuse, before sending', () => {
    const { page, http } = render(STATES['open']);
    page.form.get('defaultCountryCode')?.setValue('+20');
    page.store.save();
    expect(http.match((req) => req.method === 'PATCH')).toHaveLength(0);
    expect(page.form.get('defaultCountryCode')?.errors).toEqual({ pattern: true });
  });

  it('puts the server’s 422 on the field it names, and shows it there', async () => {
    const { page, http, fixture, host } = render(STATES['open']);
    page.form.get('defaultCountryCode')?.setValue('966');
    page.store.save();
    http
      .expectOne((req) => req.method === 'PATCH')
      .flush(
        { success: false, message: 'Invalid', errors: { defaultCountryCode: 'Unsupported country code' } },
        { status: 422, statusText: 'Unprocessable Entity' },
      );
    await fixture.whenStable();
    fixture.detectChanges();

    expect(page.form.get('defaultCountryCode')?.errors?.['server']).toBe('Unsupported country code');
    expect(host.textContent).toContain('Unsupported country code');
  });

  it('does not overwrite what someone is typing when a poll lands', () => {
    vi.useFakeTimers();
    const { page, http, fixture } = render(STATES['qr']);
    page.form.get('resultMessage')?.setValue('Typing…');
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    // Somebody else saved meanwhile: the poll carries a different wording.
    statusRequests(http)[0].flush({ ...STATES['qr'], settings: { ...SETTINGS, resultMessage: 'Changed elsewhere' } });
    fixture.detectChanges();
    expect(page.form.get('resultMessage')?.value).toBe('Typing…');
  });

  it('takes a new wording from a poll while nobody is editing', () => {
    vi.useFakeTimers();
    const { page, http, fixture } = render(STATES['qr']);
    vi.advanceTimersByTime(QR_POLL_INTERVAL_MS);
    statusRequests(http)[0].flush({ ...STATES['qr'], settings: { ...SETTINGS, resultMessage: 'Changed elsewhere' } });
    fixture.detectChanges();
    expect(page.form.get('resultMessage')?.value).toBe('Changed elsewhere');
    expect(page.store.dirty()).toBe(false);
  });

  it('inserts a placeholder at the caret', () => {
    const { page, host, fixture } = render(STATES['open']);
    page.form.get('resultMessage')?.setValue('Hello , welcome');
    fixture.detectChanges();
    const area = host.querySelector('textarea') as HTMLTextAreaElement;
    area.setSelectionRange(6, 6);
    page.insertPlaceholder('patientName');
    expect(page.form.get('resultMessage')?.value).toBe('Hello {{patientName}}, welcome');
    expect(area.selectionStart).toBe(6 + '{{patientName}}'.length);
  });
});

function dialog(close: (result?: unknown) => void, data: unknown = { phone: '' }): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: data },
    {
      provide: DialogRef,
      useValue: {
        disableClose: false,
        backdropClick: new Subject<MouseEvent>(),
        keydownEvents: new Subject<KeyboardEvent>(),
        close,
        closed: EMPTY,
      },
    },
  ];
}

type Modal = {
  form: { controls: { phone: { setValue(v: string): void; errors: Record<string, unknown> | null } } };
  send(): void;
  request(): void;
};

describe('the test message dialog', () => {
  function renderModal(component: Type<unknown>, close = vi.fn(), data?: unknown) {
    configure({ extra: dialog(close, data) });
    const fixture: ComponentFixture<unknown> = TestBed.createComponent(component);
    fixture.detectChanges();
    vi.spyOn(TestBed.inject(ToastService), 'show').mockImplementation(() => undefined);
    return {
      fixture,
      http: TestBed.inject(HttpTestingController),
      modal: fixture.componentInstance as Modal,
      host: fixture.nativeElement as HTMLElement,
      close,
    };
  }

  it('renders, pre-filled with the number it was given', () => {
    const { host } = renderModal(WhatsappTestModal, vi.fn(), { phone: '01001234567' });
    expect(host.querySelector('input, textarea')).not.toBeNull();
    expect((host.querySelector('input') as HTMLInputElement | null)?.value).toBe('01001234567');
  });

  it('sends the number with Arabic digits made ASCII, and hands the log row back', () => {
    const { http, modal, close } = renderModal(WhatsappTestModal);
    modal.form.controls.phone.setValue('٠١٠٠١٢٣٤٥٦٧');
    modal.send();
    const request = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/whatsapp/test'));
    expect(request.request.body).toEqual({ phone: '01001234567' });
    const row = { _id: 'm1', kind: 'test', phone: '01001234567', deliveryStatus: 'queued', duplicate: false, sessionConnected: true };
    request.flush(row);
    expect(close).toHaveBeenCalledWith(row);
  });

  it('puts a 422 on the number', async () => {
    const { http, modal, fixture, close } = renderModal(WhatsappTestModal);
    modal.form.controls.phone.setValue('123');
    modal.send();
    http
      .expectOne((req) => req.url.endsWith('/whatsapp/test'))
      .flush({ success: false, message: 'Invalid', errors: { phone: 'Not a valid phone' } }, { status: 422, statusText: 'x' });
    await fixture.whenStable();
    expect(modal.form.controls.phone.errors?.['server']).toBe('Not a valid phone');
    expect(close).not.toHaveBeenCalled();
  });

  it('shows a 422 that names no field of the dialog, rather than nowhere', async () => {
    const { http, modal, fixture, close } = renderModal(WhatsappTestModal);
    modal.form.controls.phone.setValue('01001234567');
    modal.send();
    http
      .expectOne((req) => req.url.endsWith('/whatsapp/test'))
      .flush(
        { success: false, message: 'Invalid', errors: { kind: 'Not allowed here' } },
        { status: 422, statusText: 'x' },
      );
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('sa-alert')?.textContent).toContain('Not allowed here');
    expect(close).not.toHaveBeenCalled();
  });
});

describe('the pairing-code panel', () => {
  it('renders, asks for a code for the number typed, and shows it with a countdown', () => {
    configure();
    const fixture = TestBed.createComponent(WhatsappPairingPanel);
    const issued = vi.fn();
    fixture.componentInstance.issued.subscribe(issued);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const panel = fixture.componentInstance as unknown as Modal;

    panel.form.controls.phone.setValue(' 01001234567 ');
    panel.request();
    const request = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/whatsapp/pairing-code'));
    expect(request.request.body).toEqual({ phone: '01001234567' });
    request.flush({ code: 'ABCD-EFGH', phone: '201001234567', expiresInSeconds: 160 });
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-pairing-code]')?.textContent).toContain('ABCD-EFGH');
    expect(host.querySelector('[data-pairing-code]')?.textContent).toContain('+201001234567');
    expect(host.querySelector('[data-pairing-countdown]')?.textContent).toContain('2:40');
    expect(issued).toHaveBeenCalledTimes(1);
    fixture.destroy();
  });
});

describe('the settings helpers', () => {
  it('sends only the fields that differ from what the server last said', () => {
    expect(settingsPayload({ ...SETTINGS, defaultCountryCode: '٩٦٦' }, SETTINGS)).toEqual({ defaultCountryCode: '966' });
    expect(settingsPayload({ ...SETTINGS }, SETTINGS)).toEqual({});
    expect(settingsPayload({ ...SETTINGS, enabled: false }, null)).toEqual({ ...SETTINGS, enabled: false });
  });

  it('counts down as m:ss, keeps a number in one piece inside a sentence, and makes digits ASCII', () => {
    expect(countdownLabel(160)).toBe('2:40');
    expect(countdownLabel(-3)).toBe('0:00');
    expect(isolate('+2010')).toBe('⁨+2010⁩');
    expect(normalizePhone(' ۰۱۰ ')).toBe('010');
  });
});
