import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { VisitReport, sampleReport } from '@lab-shared/reports';
import { ToastService } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { errorInterceptor } from '../../../core/http/error.interceptor';
import {
  DEFAULT_RESULT_MESSAGE,
  TRAIL_POLL_INTERVAL_MS,
  TRAIL_POLL_LIMIT_MS,
  WhatsappMessageRow,
  WhatsappStatus,
} from '../data-access/whatsapp.models';
import { SendResultModal, SendResultModalData } from './send-result-modal';
import { VisitWhatsappTrail } from './visit-whatsapp-trail';
import { editedMessage, resultSendMode, sendAvailability } from './whatsapp-send.helpers';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function status(patch: Partial<WhatsappStatus> = {}): WhatsappStatus {
  return {
    configured: true,
    enabled: true,
    linked: true,
    settings: { enabled: true, resultMessage: DEFAULT_RESULT_MESSAGE, attachPdf: true, defaultCountryCode: '20' },
    connection: {
      live: true,
      connectionStatus: 'open',
      qr: null,
      qrAt: null,
      pairingCode: null,
      openedAt: '2026-09-27T08:00:00.000Z',
      me: { name: 'Al-Mehwar Lab', phone: '201001234567' },
    },
    ...patch,
  };
}

/** The sample report, as a visit of Mona Ahmed's: `V-00001`, her phone on file. */
function report(phone = '01001234567'): VisitReport {
  const base = sampleReport();
  return {
    ...base,
    patient: { ...base.patient, name: 'Mona Ahmed', phone },
    visit: { ...base.visit, code: 'V-00001', createdAt: '2026-09-27T09:00:00.000Z' },
  };
}

function answer(patch: Record<string, unknown> = {}) {
  return {
    _id: 'm1',
    kind: 'result',
    phone: '01001234567',
    fileName: 'V-00001.pdf',
    deliveryStatus: 'queued',
    duplicate: false,
    sessionConnected: true,
    createdAt: '2026-09-29T07:05:00.000Z',
    ...patch,
  };
}

function configure(extra: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      // The real interceptor: the dialog reads a 400 / 402 / 422 the way the app delivers them.
      provideHttpClient(withInterceptors([errorInterceptor])),
      provideHttpClientTesting(),
      provideRouter([]),
      ...extra,
    ] as never[],
  });
}

type Modal = {
  form: { controls: { phone: { value: string; setValue(v: string): void; errors: Record<string, unknown> | null }; message: { value: string; setValue(v: string): void } } };
  send(): Promise<void>;
  sendAgain(): void;
};

describe('the send-result dialog', () => {
  const PDF = new Blob(['%PDF-1.7 sample'], { type: 'application/pdf' });

  function renderModal(options: { report?: VisitReport; data?: Partial<SendResultModalData> } = {}) {
    const close = vi.fn();
    const pdf = vi.fn(async () => PDF);
    const data: SendResultModalData = {
      visitId: 'v1',
      report: of(options.report ?? report()),
      pdf,
      ...options.data,
    };
    configure([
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
    ]);
    const toast = vi.spyOn(TestBed.inject(ToastService), 'show').mockImplementation(() => undefined);
    const fixture: ComponentFixture<SendResultModal> = TestBed.createComponent(SendResultModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    return {
      fixture,
      http,
      close,
      pdf,
      toast,
      modal: fixture.componentInstance as unknown as Modal,
      host: fixture.nativeElement as HTMLElement,
      status: (value: WhatsappStatus) => {
        http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/whatsapp/status')).flush(value);
        fixture.detectChanges();
      },
    };
  }

  const sendRequest = (http: HttpTestingController): TestRequest =>
    http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/whatsapp/visits/v1/send-result'));

  /** Until the render and the request are both under way. */
  const settle = async (fixture: ComponentFixture<unknown>) => {
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  };

  it('says the number is not linked, with the way to the settings, instead of the form', () => {
    const { host, status: answerStatus } = renderModal();
    answerStatus(status({ linked: false, connection: null }));
    expect(host.querySelector('[data-send-state="unlinked"]')).not.toBeNull();
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('[data-open-settings]')).not.toBeNull();
    expect(host.querySelector('[data-send]')).toBeNull();
  });

  it('says so when sending is switched off, or WhatsApp is not on this server', () => {
    const off = renderModal();
    off.status(status({ enabled: false }));
    expect(off.host.querySelector('[data-send-state="disabled"]')).not.toBeNull();
    expect(off.host.querySelector('form')).toBeNull();

    const none = renderModal();
    none.status(status({ configured: false, linked: false, connection: null }));
    expect(none.host.querySelector('[data-send-state="unavailable"]')).not.toBeNull();
  });

  it('opens ready: the patient and visit, her number, the lab wording filled for this visit, and the PDF line', () => {
    const { host, modal, status: answerStatus } = renderModal();
    answerStatus(status());

    expect(host.querySelector('[data-send-subject]')?.textContent).toContain('Mona Ahmed');
    expect(host.querySelector('[data-send-subject]')?.textContent).toContain('V-00001');
    expect(modal.form.controls.phone.value).toBe('01001234567');
    expect(modal.form.controls.message.value).toContain('مرحباً Mona Ahmed');
    expect(modal.form.controls.message.value).toContain('V-00001');
    expect(modal.form.controls.message.value).not.toContain('{{');
    expect(host.querySelector('[data-send-attach]')?.textContent).toContain('lis.whatsapp.send.attach');
    expect(host.querySelector('[data-send]')).not.toBeNull();
  });

  it('leaves the PDF line out when the lab sends the message alone, and renders no PDF', async () => {
    const { host, http, pdf, modal, fixture, status: answerStatus } = renderModal();
    answerStatus(status({ settings: { ...status().settings, attachPdf: false } }));
    expect(host.querySelector('[data-send-attach]')).toBeNull();

    void modal.send();
    await settle(fixture);
    const body = sendRequest(http).request.body as FormData;
    expect(pdf).not.toHaveBeenCalled();
    expect(body.has('file')).toBe(false);
  });

  it('sends the PDF and the number, not the untouched wording — then toasts and closes', async () => {
    const { http, pdf, modal, fixture, close, toast, status: answerStatus } = renderModal();
    answerStatus(status());

    void modal.send();
    await settle(fixture);
    const request = sendRequest(http);
    const body = request.request.body as FormData;
    expect(pdf).toHaveBeenCalledTimes(1);
    expect((body.get('file') as File).name).toBe('V-00001.pdf');
    expect(body.get('phone')).toBe('01001234567');
    expect(body.has('message')).toBe(false);
    expect(body.has('force')).toBe(false);

    request.flush(answer(), { status: 202, statusText: 'Accepted' });
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm1' }));
  });

  it('sends an edited message', async () => {
    const { http, modal, fixture, status: answerStatus } = renderModal();
    answerStatus(status());
    modal.form.controls.message.setValue('Your results are ready.');
    void modal.send();
    await settle(fixture);
    expect((sendRequest(http).request.body as FormData).get('message')).toBe('Your results are ready.');
  });

  it('asks for the number when the patient has none', () => {
    const { host, modal, status: answerStatus } = renderModal({ report: report('') });
    answerStatus(status());
    expect(modal.form.controls.phone.value).toBe('');
    expect(modal.form.controls.phone.errors?.['required']).toBe(true);
    expect(host.querySelector('form')).not.toBeNull();
  });

  it('on a duplicate says when it went, and "Send again" repeats the call forced with the same PDF', async () => {
    const { host, http, pdf, modal, fixture, close, status: answerStatus } = renderModal();
    answerStatus(status());

    void modal.send();
    await settle(fixture);
    sendRequest(http).flush(answer({ duplicate: true, sessionConnected: undefined }), { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();

    expect(host.querySelector('[data-send-state="duplicate"]')?.textContent).toContain('lis.whatsapp.send.alreadySent');
    expect(host.querySelector('[data-send-again]')).not.toBeNull();
    expect(close).not.toHaveBeenCalled();

    modal.sendAgain();
    await settle(fixture);
    const again = sendRequest(http);
    expect((again.request.body as FormData).get('force')).toBe('true');
    expect(pdf).toHaveBeenCalledTimes(1);
    again.flush(answer({ _id: 'm2' }), { status: 202, statusText: 'Accepted' });
    expect(close).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm2' }));
  });

  it('when the lab number is offline says the message is queued, with the way to the settings', async () => {
    const { host, http, modal, fixture, close, toast, status: answerStatus } = renderModal();
    answerStatus(status());

    void modal.send();
    await settle(fixture);
    sendRequest(http).flush(answer({ sessionConnected: false }), { status: 202, statusText: 'Accepted' });
    fixture.detectChanges();

    expect(host.querySelector('[data-send-state="queued"]')?.textContent).toContain('lis.whatsapp.send.queuedOffline');
    expect(host.querySelector('[data-open-settings]')).not.toBeNull();
    expect(host.querySelector('form')).toBeNull();
    expect(close).not.toHaveBeenCalled();
    expect(toast).not.toHaveBeenCalledWith(expect.objectContaining({ type: 'success' }));
  });

  it('shows the server refusal, and a 422 under its field', async () => {
    const { host, http, modal, fixture, status: answerStatus } = renderModal();
    answerStatus(status());

    void modal.send();
    await settle(fixture);
    sendRequest(http).flush(
      { success: false, message: 'This patient has no phone number.' },
      { status: 400, statusText: 'Bad Request' },
    );
    fixture.detectChanges();
    expect(host.querySelector('[data-send-error]')?.textContent).toContain('This patient has no phone number.');

    void modal.send();
    await settle(fixture);
    sendRequest(http).flush(
      { success: false, message: 'Invalid', errors: { phone: 'Not a valid phone' } },
      { status: 422, statusText: 'Unprocessable' },
    );
    await fixture.whenStable();
    expect(modal.form.controls.phone.errors?.['server']).toBe('Not a valid phone');
    fixture.detectChanges();
    expect(host.querySelector('[data-send-error]')).toBeNull();
  });

  it('shows a 422 that names no field of the dialog beside the button, rather than nowhere', async () => {
    const { host, http, modal, fixture, status: answerStatus } = renderModal();
    answerStatus(status());

    void modal.send();
    await settle(fixture);
    // `file` has no control here: applyServerErrors parks it on the form group,
    // which the dialog does not draw, and the interceptor never toasts a 422.
    sendRequest(http).flush(
      { success: false, message: 'Invalid', errors: { file: 'The file must be a PDF.' } },
      { status: 422, statusText: 'Unprocessable' },
    );
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-send-error]')?.textContent).toContain('The file must be a PDF.');
  });
});

describe('the WhatsApp trail of a visit', () => {
  afterEach(() => vi.useRealTimers());

  const row = (id: string, deliveryStatus: string, patch: Partial<WhatsappMessageRow> = {}): WhatsappMessageRow =>
    ({
      _id: id,
      kind: 'result',
      phone: '01001234567',
      deliveryStatus,
      createdAt: '2026-09-29T07:05:00.000Z',
      ...patch,
    }) as WhatsappMessageRow;

  function renderTrail(resendable = true) {
    configure();
    const fixture = TestBed.createComponent(VisitWhatsappTrail);
    fixture.componentRef.setInput('visitId', 'v1');
    fixture.componentRef.setInput('resendable', resendable);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    const pending = () => http.match((req) => req.method === 'GET' && req.url.endsWith('/whatsapp/visits/v1/messages'));
    return { fixture, http, pending, host: fixture.nativeElement as HTMLElement };
  }

  it('draws each send with its delivery, and why a failed one failed with "Send again"', () => {
    const { fixture, pending, host } = renderTrail();
    const requests = pending();
    expect(requests.length).toBe(1);
    requests[0].flush([
      row('m4', 'read'),
      row('m3', 'delivered'),
      row('m2', 'failed', { error: 'The number is not on WhatsApp' }),
      row('m1', 'revoked'),
    ]);
    fixture.detectChanges();

    const rows = Array.from(host.querySelectorAll('[data-trail-row]'));
    expect(rows.map((item) => item.getAttribute('data-status'))).toEqual(['read', 'delivered', 'failed', 'revoked']);
    expect(host.querySelectorAll('app-whatsapp-delivery-status').length).toBe(4);
    expect(rows[2].querySelector('[data-trail-row-error]')?.textContent).toContain('The number is not on WhatsApp');
    expect(host.querySelectorAll('[data-trail-resend]').length).toBe(1);

    const resend = vi.fn();
    fixture.componentInstance.resend.subscribe(resend);
    (rows[2].querySelector('[data-trail-resend] button') as HTMLButtonElement | null)?.click();
    expect(resend).toHaveBeenCalledWith(expect.objectContaining({ _id: 'm2' }));
  });

  it('offers no "Send again" without the right to send, and draws nothing before a first send', () => {
    const { fixture, pending, host } = renderTrail(false);
    pending()[0].flush([row('m2', 'failed', { error: 'x' })]);
    fixture.detectChanges();
    expect(host.querySelector('[data-trail-resend]')).toBeNull();

    const empty = renderTrail();
    empty.pending()[0].flush([]);
    empty.fixture.detectChanges();
    expect(empty.host.querySelector('[data-whatsapp-trail]')).toBeNull();
  });

  it('re-reads every 15 s while a send is on its way, and stops when it is destroyed', () => {
    vi.useFakeTimers();
    const { fixture, pending } = renderTrail();
    pending()[0].flush([row('m1', 'queued')]);

    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS);
    const second = pending();
    expect(second.length).toBe(1);
    second[0].flush([row('m1', 'sent')]);

    fixture.destroy();
    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS * 3);
    expect(pending().length).toBe(0);
  });

  it('stops re-reading once nothing is on its way, and after five minutes regardless', () => {
    vi.useFakeTimers();
    const { pending } = renderTrail();
    pending()[0].flush([row('m1', 'delivered')]);
    vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS * 2);
    expect(pending().length).toBe(0);

    const stuck = renderTrail();
    stuck.pending()[0].flush([row('m1', 'queued')]);
    let polls = 0;
    for (let elapsed = 0; elapsed < TRAIL_POLL_LIMIT_MS + TRAIL_POLL_INTERVAL_MS * 4; elapsed += TRAIL_POLL_INTERVAL_MS) {
      vi.advanceTimersByTime(TRAIL_POLL_INTERVAL_MS);
      for (const request of stuck.pending()) {
        polls++;
        request.flush([row('m1', 'queued')]);
      }
    }
    expect(polls).toBe(TRAIL_POLL_LIMIT_MS / TRAIL_POLL_INTERVAL_MS);
  });
});

describe('the send rules', () => {
  it('sends a finished visit, asks for any other, and never offers a cancelled one', () => {
    expect(resultSendMode('completed')).toBe('ready');
    expect(resultSendMode('delivered')).toBe('ready');
    expect(resultSendMode('in_progress')).toBe('confirm');
    expect(resultSendMode(null)).toBe('confirm');
    expect(resultSendMode('cancelled')).toBe('hidden');
  });

  it('reads what the dialog may do from the status', () => {
    expect(sendAvailability(status({ configured: false }))).toBe('unavailable');
    expect(sendAvailability(status({ enabled: false }))).toBe('disabled');
    expect(sendAvailability(status({ linked: false, connection: null }))).toBe('unlinked');
    expect(sendAvailability(status())).toBe('ready');
    expect(sendAvailability(status({ connection: { ...status().connection!, live: false } }))).toBe('offline');
  });

  it('sends the message only when it was edited', () => {
    expect(editedMessage(' Hello ', 'Hello')).toBeNull();
    expect(editedMessage('', 'Hello')).toBeNull();
    expect(editedMessage('Hi', 'Hello')).toBe('Hi');
  });
});
