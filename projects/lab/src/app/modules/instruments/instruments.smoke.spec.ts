import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { provideModal } from '@space/ui-modal';
import { Tabs } from '@space/ui';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { routes } from '../../app.routes';
import { ConnectorFormModal } from './connector-form-modal';
import { ConnectorKeyModal } from './connector-key-modal';
import { ConnectorsPage } from './connectors-page';
import { InstrumentMessagesApi, InstrumentsApi } from './data-access/instruments.api';
import {
  CONNECTOR_ONLINE_MS,
  formatValueMap,
  InstrumentMessageRow,
  InstrumentPreset,
  InstrumentRow,
  isConnectorOnline,
  parseValueMap,
  SeenCode,
  statusColor,
} from './data-access/instruments.models';
import { InstrumentFormModal } from './instrument-form-modal';
import { InstrumentHistograms } from './reading/instrument-histograms';
import { InstrumentMappingsPage } from './instrument-mappings-page';
import { InstrumentMessageModal } from './instrument-message-modal';
import { InstrumentMessagesPage } from './instrument-messages-page';
import { InstrumentsPage } from './instruments-page';
import { readingHints } from './reading/instrument-reading-preview';
import { readMessage, ReadSettings } from './reading/message-reading';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ALL = { has: () => true, hasAny: () => true, hasAll: () => true };

function configure(extra: unknown[] = [], routeTable: unknown[] = []): void {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter(routeTable as never[]),
      { provide: PermissionsService, useValue: ALL },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...provideModal(),
      ...extra,
    ] as never[],
  });
}

function dialog(data: unknown, close: (result?: unknown) => void = () => undefined): unknown[] {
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

const page = (items: unknown[]) => ({
  data: items,
  pagination: { total: items.length, page: 1, limit: 20, pages: 1 },
});

const HGB = '6a00000000000000000000a1';
const NIT = '6a00000000000000000000a2';

const INSTRUMENT: InstrumentRow = {
  _id: '6a0000000000000000000041',
  name: 'Sysmex XN-1000',
  preset: 'sysmex-xn',
  manufacturer: 'Sysmex',
  model: 'XN-1000',
  discipline: 'hematology',
  connector: null,
  protocol: 'astm',
  direction: 'bidirectional',
  transport: 'tcp',
  serial: { port: null, baudRate: 9600, dataBits: 8, parity: 'none', stopBits: 1, flowControl: 'none' },
  tcp: { role: 'server', host: null, port: 5100 },
  astm: { lowLevel: 'e1381', frameSize: null, sampleIdField: 'O.3', codeComponent: 4 },
  hl7: { version: '2.3.1', mllp: true, sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 1, ack: true },
  encoding: 'ascii',
  logQc: true,
  mappings: [
    { code: 'HGB', parameter: HGB, factor: 10, offset: null, decimals: 1, valueMap: null, sendInOrders: true, isActive: true },
    { code: 'NIT', parameter: NIT, valueMap: [{ from: 'NEG', to: 'Negative' }], sendInOrders: false, isActive: true },
    { code: 'OLD', parameter: HGB, isActive: false },
  ],
  configRevision: 3,
  isActive: true,
  linkState: 'unknown',
};

const PRESET: InstrumentPreset = {
  key: 'mindray-bc-6800',
  manufacturer: 'Mindray',
  model: 'BC-6800',
  discipline: 'hematology',
  protocol: 'hl7',
  transports: ['tcp'],
  defaultTransport: 'tcp',
  tcp: { role: 'client', port: 5600 },
  bidirectional: false,
  hl7: { version: '2.3.1', sampleIdField: 'OBR.3', codeComponent: 2, message: 'ORU^R01' },
  notes: 'Turn on the LIS output in the analyser setup.',
  confidence: 'medium',
  mappingCount: 28,
};

const MESSAGE: InstrumentMessageRow = {
  _id: '6a0000000000000000000051',
  messageId: 'c1-000123',
  instrument: INSTRUMENT._id,
  connector: '6a0000000000000000000031',
  kind: 'result',
  sampleId: '260912001',
  records: [
    { code: 'HGB', value: '13.4', unit: 'g/dL', flags: ['N'] },
    { code: 'XYZ', value: '7' },
  ],
  raw: 'H|\\^&|||XN\rL|1|N',
  status: 'unmatched_codes',
  outcome: {
    applied: [{ visitItem: 'vi1', test: 't1', testName: 'CBC', codes: ['HGB'] }],
    unmappedCodes: ['XYZ'],
    notOrdered: [],
    refused: [],
    skipped: [],
  },
  visit: 'v1',
  visitCode: 'V-00070',
  needsAttention: true,
  receivedAt: '2026-10-12T08:30:00.000Z',
};

/** The CLAUDE.md rule: every screen and modal renders, or a template slip ships an empty page. */
describe('the analyser screens render', () => {
  it('has its four routes, the mappings page under the analyser id', () => {
    const shell = routes.find((route) => route.path === '' && !!route.children)!.children ?? [];
    const paths = shell.map((route) => route.path);
    for (const path of ['instruments', 'instruments/:id/mappings', 'instrument-connectors', 'instrument-messages']) {
      expect(paths).toContain(path);
    }
  });

  for (const [name, component] of [
    ['analysers list', InstrumentsPage],
    ['connectors list', ConnectorsPage],
    ['messages list', InstrumentMessagesPage],
  ] as const) {
    it(`renders the ${name}`, () => {
      configure();
      const fixture = TestBed.createComponent(component as Type<unknown>);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  for (const value of ['new', INSTRUMENT._id]) {
    it(`renders the analyser form for ${value === 'new' ? 'a new' : 'an existing'} analyser`, () => {
      configure(dialog({ value }));
      const fixture = TestBed.createComponent(InstrumentFormModal);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });

    it(`renders the connector form for ${value === 'new' ? 'a new' : 'an existing'} connector`, () => {
      configure(dialog({ value }));
      const fixture = TestBed.createComponent(ConnectorFormModal);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('lists the histograms a pasted count carries, read off their names — and saves a code set by hand', async () => {
    configure(dialog({ value: 'new' }));
    const fixture = TestBed.createComponent(InstrumentFormModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as FormModal & { readingText: { set(text: string): void } };
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-histograms-none]')).not.toBeNull();

    modal.form.get('protocol')?.setValue('hl7', { emitModelToViewChange: false });
    modal.readingText.set(
      [
        'MSH|^~\\&|||||20261129174505||ORU^R01|1|P|2.3.1',
        'OBR|1||V-00090|00001^Automated Count^99MRC',
        'OBX|1|NM|6690-2^WBC^LN||11.8|10*3/uL',
        'OBX|2|ED|15008^WBC Histogram. BMP^99MRC||<binary omitted>||||||F',
        'OBX|3|ED|15116^Curve 3^99MRC||<binary omitted>||||||F',
      ].join('\r'),
    );
    await fixture.whenStable();
    fixture.detectChanges();

    const rows = [...host.querySelectorAll<HTMLElement>('[data-histogram-code]')];
    expect(rows.map((row) => row.getAttribute('data-histogram-code'))).toEqual(['15008', '15116']);
    // Read off its name; the second one's name says nothing, so it is "another" until set.
    expect(rows[0].querySelector('[data-histogram-kind]')?.getAttribute('data-histogram-kind')).toBe('wbc');
    expect(rows[1].querySelector('[data-histogram-kind]')?.getAttribute('data-histogram-kind')).toBe('other');

    const table = fixture.debugElement.query(By.directive(InstrumentHistograms)).componentInstance as unknown as { setKind(code: string, kind: string): void };
    table.setKind('15116', 'plt');
    expect(modal.form.get('histogramCodes')?.value).toEqual([{ code: '15116', kind: 'plt' }]);
  });

  it('renders the settings each choice reveals: serial, a TCP client’s host, HL7', async () => {
    configure(dialog({ value: 'new' }));
    const fixture = TestBed.createComponent(InstrumentFormModal);
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as FormModal;
    const host = fixture.nativeElement as HTMLElement;

    modal.form.get('transport')?.setValue('serial', { emitModelToViewChange: false });
    modal.form.get('protocol')?.setValue('hl7', { emitModelToViewChange: false });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-serial-settings]')).toBeTruthy();
    expect(host.querySelector('[data-hl7-settings]')).toBeTruthy();
    expect(host.querySelector('[data-astm-settings]')).toBeNull();

    modal.form.get('transport')?.setValue('tcp', { emitModelToViewChange: false });
    modal.form.get('tcp.role')?.setValue('client', { emitModelToViewChange: false });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-tcp-settings]')).toBeTruthy();
    expect(host.querySelector('[data-serial-settings]')).toBeNull();
  });

  it('shows a new key with the server address beside it', () => {
    configure(dialog({ name: 'Haematology PC', key: 'lck_abc123' }));
    const fixture = TestBed.createComponent(ConnectorKeyModal);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-connector-key]')?.textContent).toContain('lck_abc123');
    expect(host.querySelector('[data-connector-server]')?.textContent?.trim()).toBeTruthy();
  });

  it('draws an analyser row with its address and, without a connector, says so', async () => {
    configure();
    const fixture = TestBed.createComponent(InstrumentsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/instruments'))
      .flush(page([INSTRUMENT]));
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    // The connector listens: the analyser connects to any address on 5100.
    expect(host.querySelector('[data-instrument-link]')?.textContent).toContain('*:5100');
    expect(host.querySelector('[data-instrument-state]')?.textContent).toContain('lis.instruments.noConnector');
    // Inactive codes are not counted as mapped.
    expect(host.querySelector('[data-instrument-mappings]')?.textContent).toContain('lis.instruments.mappedCodes');
    // A real link in the link colour, to the analyser's code table.
    const codes = host.querySelector('[data-instrument-mappings]') as HTMLAnchorElement;
    expect(codes.tagName).toBe('A');
    expect(codes.getAttribute('href')).toBe(`/instruments/${INSTRUMENT._id}/mappings`);
    expect(codes.className).toContain('text-primary-600');
  });

  it('reads a connector as online while it reports in, and offline after two minutes of silence', async () => {
    configure();
    const fixture = TestBed.createComponent(ConnectorsPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const recent = new Date(Date.now() - 20_000).toISOString();
    const stale = new Date(Date.now() - CONNECTOR_ONLINE_MS - 1_000).toISOString();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith('/instrument-connectors'))
      .flush(
        page([
          { _id: 'c1', name: 'Bench PC', isActive: true, lastSeenAt: recent, keyHint: 'a1b2' },
          { _id: 'c2', name: 'Old PC', isActive: true, lastSeenAt: stale, keyHint: 'c3d4' },
          { _id: 'c3', name: 'New PC', isActive: true, lastSeenAt: null, keyHint: 'e5f6' },
        ]),
      );
    await fixture.whenStable();
    fixture.detectChanges();

    const states = [...(fixture.nativeElement as HTMLElement).querySelectorAll('[data-connector-status]')].map(
      (cell) => cell.textContent ?? '',
    );
    expect(states[0]).toContain('lis.instruments.connector.online');
    expect(states[1]).toContain('lis.instruments.connector.offline');
    expect(states[2]).toContain('lis.instruments.connector.neverSeen');
  });

  it('opens on the inbox, and the log is one switch away', async () => {
    configure();
    const fixture = TestBed.createComponent(InstrumentMessagesPage);
    fixture.detectChanges();
    await fixture.whenStable();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.includes('/instrument-messages?inbox=true')).flush(page([MESSAGE]));
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).textContent).toContain('260912001');

    (fixture.componentInstance as unknown as { show(inbox: boolean): void }).show(false);
    await fixture.whenStable();
    const all = http.expectOne((req) => req.url.endsWith('/instrument-messages'));
    expect(all.request.urlWithParams).not.toContain('inbox=');
  });
});

describe('an analyser message', () => {
  it('says what became of each code, and offers the three ways to resolve it', async () => {
    configure(dialog({ id: MESSAGE._id }));
    const fixture = TestBed.createComponent(InstrumentMessageModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith(`/instrument-messages/${MESSAGE._id}`))
      .flush(MESSAGE);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    const detail = host.querySelector('[data-message-detail]')?.textContent ?? '';
    expect(detail).toContain('lis.instruments.fate.applied');
    expect(detail).toContain('lis.instruments.fate.unmapped');
    expect(detail).toContain('CBC');
    expect(host.querySelector('[data-message-actions]')).toBeTruthy();
  });

  it('closes once a re-run leaves nothing to look at', async () => {
    const close = vi.fn();
    configure(dialog({ id: MESSAGE._id }, close));
    const fixture = TestBed.createComponent(InstrumentMessageModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith(`/instrument-messages/${MESSAGE._id}`)).flush(MESSAGE);
    await fixture.whenStable();

    (fixture.componentInstance as unknown as { retry(): void }).retry();
    http
      .expectOne((req) => req.url.endsWith(`/instrument-messages/${MESSAGE._id}/retry`))
      .flush({ ...MESSAGE, status: 'applied', needsAttention: false });
    expect(close).toHaveBeenCalledWith(true);
  });

  /** A Finecare prolactin above its range: refused as censored, on a known visit. */
  const CENSORED: InstrumentMessageRow = {
    ...MESSAGE,
    _id: '6a0000000000000000000053',
    records: [{ code: 'PRL', value: '>200.0', unit: 'ng/mL' }],
    status: 'partial',
    outcome: { applied: [], unmappedCodes: [], notOrdered: [], refused: [{ code: 'PRL', reason: 'censored', detail: '>200.0' }], skipped: [] },
  };

  async function openMessage(row: InstrumentMessageRow, close: (result?: unknown) => void = () => undefined) {
    configure(dialog({ id: row._id }, close));
    const fixture = TestBed.createComponent(InstrumentMessageModal);
    fixture.detectChanges();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.url.endsWith(`/instrument-messages/${row._id}`)).flush(row);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, http, host: fixture.nativeElement as HTMLElement };
  }

  it('a value the analyser could not enter is typed right there, and the message resolves', async () => {
    const close = vi.fn();
    const { fixture, http, host } = await openMessage(CENSORED, close);
    expect(host.querySelector('[data-message-manual]')).toBeTruthy();
    const save = host.querySelector('[data-message-manual-save] button') as HTMLButtonElement;
    expect(save.disabled).toBe(true);

    (fixture.componentInstance as unknown as { type(code: string, value: string): void }).type('PRL', ' 236.5 ');
    fixture.detectChanges();
    (host.querySelector('[data-message-manual-save] button') as HTMLButtonElement).click();
    const request = http.expectOne((req) => req.url.endsWith(`/instrument-messages/${CENSORED._id}/enter`));
    expect(request.request.body).toEqual({ code: 'PRL', value: '236.5' });
    request.flush({
      ...CENSORED,
      status: 'resolved',
      needsAttention: false,
      manualEntries: [{ code: 'PRL', value: '236.5', visitItem: 'vi1', at: '2026-11-23T20:00:00.000Z' }],
    });
    expect(close).toHaveBeenCalledWith(true);
  });

  it('says so when the server refuses the typed value, and keeps the field', async () => {
    const { fixture, http, host } = await openMessage(CENSORED);
    (fixture.componentInstance as unknown as { type(code: string, value: string): void }).type('PRL', '>200');
    fixture.detectChanges();
    (host.querySelector('[data-message-manual-save] button') as HTMLButtonElement).click();
    http
      .expectOne((req) => req.url.endsWith(`/instrument-messages/${CENSORED._id}/enter`))
      .flush({ message: 'validation.invalidValue' }, { status: 422, statusText: 'Unprocessable Entity' });
    await fixture.whenStable();
    fixture.detectChanges();
    expect(host.querySelector('[data-message-manual-error]')?.textContent).toContain('lis.instruments.message.manualRefused');
    expect(host.querySelector('[data-message-manual]')).toBeTruthy();
  });

  it('shows what was typed already, and offers no field without a visit', async () => {
    const entered = await openMessage({
      ...CENSORED,
      manualEntries: [{ code: 'PRL', value: '236.5', visitItem: 'vi1', at: '2026-11-23T20:00:00.000Z' }],
    });
    expect(entered.host.querySelector('[data-message-manual-done]')?.textContent).toContain('lis.instruments.message.enteredManually');
    expect(entered.host.querySelector('[data-message-manual]')).toBeNull();

    const noVisit = await openMessage({ ...CENSORED, visit: null, visitCode: null });
    expect(noVisit.host.querySelector('[data-message-manual]')).toBeNull();
  });

  it('shows its histograms as the server read them — a curve drawn, an image stored, one unread with what came', async () => {
    const curve = Array.from({ length: 64 }, (_, i) => (i * 7) % 120);
    const { host } = await openMessage({
      ...MESSAGE,
      histograms: [
        { code: '15008', name: 'WBC Histogram. BMP', kind: 'wbc', format: 'image', image: { key: 'k', mimeType: 'image/png', size: 700 } },
        { code: '15050', name: 'RBC Histogram. Binary', kind: 'rbc', format: 'data', points: curve, lines: [33] },
        { code: '15116', kind: 'plt', format: 'unreadable', preview: '^Image^BMP^Base64^@@@' },
      ],
    });
    const items = [...host.querySelectorAll<HTMLElement>('[data-message-histogram]')];
    expect(items.map((item) => item.getAttribute('data-message-histogram'))).toEqual(['wbc', 'rbc', 'plt']);
    expect(items[1].querySelector('[data-histogram-curve]')).not.toBeNull();
    expect(items[2].querySelector('pre')?.textContent).toContain('^Image^BMP^Base64^@@@');
    expect(items[0].textContent).toContain('lis.instruments.histograms.format.image');
  });

  it('offers nothing to resolve on a message that needs no one', async () => {
    configure(dialog({ id: MESSAGE._id }));
    const fixture = TestBed.createComponent(InstrumentMessageModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith(`/instrument-messages/${MESSAGE._id}`))
      .flush({ ...MESSAGE, status: 'applied', needsAttention: false });
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-message-actions]')).toBeNull();
  });
});

type FormModal = {
  form: {
    get(path: string): { value: unknown; setValue(value: unknown, options?: object): void } | null;
  };
  store: { save(): void };
};

describe('an analyser preset', () => {
  function open(value: string, api: Record<string, unknown>) {
    configure([...dialog({ value }), { provide: InstrumentsApi, useValue: { presets: () => of([PRESET]), ...api } }]);
    const fixture = TestBed.createComponent(InstrumentFormModal);
    fixture.detectChanges();
    return { fixture, modal: fixture.componentInstance as unknown as FormModal };
  }

  it('fills a new analyser with the model’s usual settings, and sends which preset it came from', () => {
    const create = vi.fn(() => of({ ...INSTRUMENT }));
    const { modal } = open('new', { get: () => of(null), create });

    modal.form.get('preset')?.setValue(PRESET.key);
    expect(modal.form.get('manufacturer')?.value).toBe('Mindray');
    expect(modal.form.get('protocol')?.value).toBe('hl7');
    expect(modal.form.get('tcp.role')?.value).toBe('client');
    expect(modal.form.get('hl7.codeComponent')?.value).toBe(2);

    // The analyser's own address is the one thing a preset cannot know. Typed
    // once, as the analyser's IP (D33): the PC dials it, so it is `host` too.
    modal.form.get('tcp.deviceIp')?.setValue(' 192.168.1.40 ');
    modal.store.save();

    expect(create).toHaveBeenCalledTimes(1);
    const body = (create.mock.calls[0] as unknown[])[0] as Record<string, any>;
    expect(body).toMatchObject({
      preset: PRESET.key,
      name: 'Mindray BC-6800',
      discipline: 'hematology',
      direction: 'unidirectional',
      transport: 'tcp',
      tcp: { role: 'client', host: '192.168.1.40', port: 5600, deviceIp: '192.168.1.40', deviceMask: '255.255.255.0' },
      hl7: { version: '2.3.1', sampleIdField: 'OBR.3', codeComponent: 2, mllp: true, ack: true },
    });
    // `message` is the preset's note on the HL7 trigger, never a setting.
    expect(body['hl7']).not.toHaveProperty('message');
  });

  it('keeps a name the person already typed', () => {
    const { modal } = open('new', { get: () => of(null), create: () => of(INSTRUMENT) });
    modal.form.get('name')?.setValue('CBC bench 2');
    modal.form.get('preset')?.setValue(PRESET.key);
    expect(modal.form.get('name')?.value).toBe('CBC bench 2');
  });

  it('never re-applies a preset over an existing analyser', async () => {
    const update = vi.fn(() => of({ ...INSTRUMENT }));
    const { fixture, modal } = open(INSTRUMENT._id, { get: () => of({ ...INSTRUMENT }), update });
    await fixture.whenStable();

    modal.form.get('preset')?.setValue(PRESET.key, { emitModelToViewChange: false });
    expect(modal.form.get('manufacturer')?.value).toBe('Sysmex');
    modal.store.save();
    const body = (update.mock.calls[0] as unknown[])[1] as Record<string, unknown>;
    expect(body).not.toHaveProperty('preset');
    // No network typed: nothing of it is saved — not even the mask the field starts at.
    expect(body['tcp']).toEqual({ role: 'server', host: null, port: 5100, deviceIp: null, deviceMask: null, deviceGateway: null, lisIp: null });
  });

  it('opens an analyser the PC dials with its address as the analyser’s IP, and keeps the two together', async () => {
    const update = vi.fn(() => of({ ...INSTRUMENT }));
    const dialled = { ...INSTRUMENT, tcp: { role: 'client' as const, host: '192.168.1.40', port: 5600 } };
    const { fixture, modal } = open(INSTRUMENT._id, { get: () => of(dialled), update });
    await fixture.whenStable();
    expect(modal.form.get('tcp.deviceIp')?.value).toBe('192.168.1.40');

    modal.form.get('tcp.deviceIp')?.setValue('192.168.1.41');
    modal.store.save();
    const body = (update.mock.calls[0] as unknown[])[1] as Record<string, any>;
    expect(body['tcp']).toMatchObject({ role: 'client', host: '192.168.1.41', deviceIp: '192.168.1.41' });
  });
});

describe('the code table', () => {
  async function open(api: Record<string, unknown>) {
    configure(
      [{ provide: InstrumentsApi, useValue: { get: () => of({ ...INSTRUMENT }), seenCodes: () => of([]), ...api } }],
      [{ path: 'instruments/:id/mappings', component: InstrumentMappingsPage }],
    );
    const harness = await RouterTestingHarness.create(`/instruments/${INSTRUMENT._id}/mappings`);
    await harness.fixture.whenStable();
    harness.detectChanges();
    return {
      harness,
      page: harness.routeDebugElement!.componentInstance as {
        rows: { length: number; at(i: number): unknown; controls: unknown[] };
        save(): void;
        add(): void;
        savedOption(row: unknown, loaded: { _id: unknown }[]): { value: string; label: string } | null;
      },
    };
  }

  it('names the saved parameters, even beyond the picker’s 50-row window', async () => {
    const parameterLabels = vi.fn(() => of([
      { _id: HGB, label: 'Haemoglobin' },
      { _id: NIT, label: 'Nitrite' },
    ]));
    const { harness, page } = await open({ parameterLabels });

    expect(page.rows.length).toBe(3);
    expect(harness.routeNativeElement?.querySelectorAll('[data-mapping-row]').length).toBe(3);
    // One request for the whole table, each id once.
    expect(parameterLabels).toHaveBeenCalledTimes(1);
    expect(parameterLabels).toHaveBeenCalledWith([HGB, NIT]);
    expect(page.savedOption(page.rows.at(0), [])).toEqual({ value: HGB, label: 'Haemoglobin' });
    // Already in the picker's own list: no second option for it.
    expect(page.savedOption(page.rows.at(0), [{ _id: HGB }])).toBeNull();
  });

  it('saves the whole table: numbers or null, the value map as pairs', async () => {
    const setMappings = vi.fn(() => of({ ...INSTRUMENT }));
    const { page } = await open({ parameterLabels: () => of([]), setMappings });

    page.save();
    expect(setMappings).toHaveBeenCalledWith(INSTRUMENT._id, [
      { code: 'HGB', parameter: HGB, factor: 10, offset: null, decimals: 1, valueMap: null, sendInOrders: true, isActive: true, note: null },
      {
        code: 'NIT',
        parameter: NIT,
        factor: null,
        offset: null,
        decimals: null,
        valueMap: [{ from: 'NEG', to: 'Negative' }],
        sendInOrders: false,
        isActive: true,
        note: null,
      },
      { code: 'OLD', parameter: HGB, factor: null, offset: null, decimals: null, valueMap: null, sendInOrders: true, isActive: false, note: null },
    ]);
  });

  it('does not save a row without its code or parameter', async () => {
    const setMappings = vi.fn(() => of({ ...INSTRUMENT }));
    const { page } = await open({ parameterLabels: () => of([]), setMappings });
    page.add();
    page.save();
    expect(setMappings).not.toHaveBeenCalled();
  });

  /** What a Finecare sent, as `GET /instruments/:id/seen-codes` answers it. */
  const seen = (code: string, extra: Partial<SeenCode> = {}): SeenCode => ({
    code,
    count: 3,
    value: '3.34',
    unit: 'mIU/L',
    lastAt: '2026-11-23T19:08:00.000Z',
    mapped: false,
    parameter: null,
    parameterName: null,
    parameterUnit: null,
    factor: null,
    decimals: null,
    note: null,
    ...extra,
  });
  const FT4 = '6a00000000000000000000a3';
  const TSH = '6a00000000000000000000a4';

  it('lists the codes the analyser SENT and the table does not map, and adds them with their factor', async () => {
    const setMappings = vi.fn(() => of({ ...INSTRUMENT }));
    const seenCodes = () =>
      of([
        seen('HGB', { mapped: true }),
        seen('TSH', { parameter: TSH, parameterName: 'TSH', parameterUnit: 'µIU/mL' }),
        seen('fT4', { value: '22.02', unit: 'pmol/L', parameter: FT4, parameterName: 'Free T4', parameterUnit: 'ng/dL', factor: 0.0777, decimals: 2 }),
        seen('fT3', { value: '6.31', unit: 'pmol/L', parameter: HGB, parameterName: 'Free T3', parameterUnit: 'pg/mL' }),
        seen('XYZ'),
      ]);
    const { harness, page } = await open({ parameterLabels: () => of([]), seenCodes, setMappings });
    const host = harness.routeNativeElement as HTMLElement;

    // HGB is mapped already: four to add.
    const rows = host.querySelectorAll('[data-mapping-seen-row]');
    expect([...rows].map((row) => row.querySelector('bdi')?.textContent?.trim())).toEqual(['TSH', 'fT4', 'fT3', 'XYZ']);
    // mIU/L is µIU/mL: no warning on TSH; fT3's pmol/L against pg/mL, with no factor known, is warned.
    expect(rows[0].querySelector('[data-mapping-unit-differs]')).toBeNull();
    expect(rows[2].querySelector('[data-mapping-unit-differs]')).toBeTruthy();
    expect(rows[1].textContent).toContain('× 0.0777');

    (rows[1].querySelector('[data-mapping-seen-add] button') as HTMLButtonElement).click();
    harness.detectChanges();
    expect(host.querySelectorAll('[data-mapping-seen-row]').length).toBe(3);

    (host.querySelector('[data-mapping-seen-all] button') as HTMLButtonElement).click();
    harness.detectChanges();
    // Everything sent is in the table now: the section goes.
    expect(host.querySelector('[data-mapping-seen]')).toBeNull();
    expect(page.rows.length).toBe(3 + 4);

    // XYZ has no parameter yet: the table will not save until somebody picks one.
    page.save();
    expect(setMappings).not.toHaveBeenCalled();
  });

  it('a result the analyser writes in the parameter’s own unit too is entered as written: no factor, no warning', async () => {
    const seenCodes = () =>
      of([
        seen('fT4', {
          value: '22.02',
          unit: 'pmol/L',
          alternatives: [{ value: '1.70', unit: 'ng/dl' }],
          asWritten: { value: '1.70', unit: 'ng/dl' },
          parameter: FT4,
          parameterName: 'Free T4',
          parameterUnit: 'ng/dL',
        }),
      ]);
    const { harness, page } = await open({ parameterLabels: () => of([]), seenCodes });
    const host = harness.routeNativeElement as HTMLElement;
    const row = host.querySelector('[data-mapping-seen-row]')!;
    expect(row.querySelector('[data-mapping-as-written]')?.textContent).toContain('lis.instruments.mapping.seenAsWritten');
    expect(row.querySelector('[data-mapping-unit-differs]')).toBeNull();
    expect(row.textContent).not.toContain('×');

    (row.querySelector('[data-mapping-seen-add] button') as HTMLButtonElement).click();
    harness.detectChanges();
    const added = (page.rows.at(page.rows.length - 1) as { getRawValue(): Record<string, unknown> }).getRawValue();
    expect(added).toMatchObject({ code: 'fT4', parameter: FT4, factor: null, decimals: null });
  });

  it('carries a factor from the preset’s suggestion too', async () => {
    const suggestions = () =>
      of([{ code: 'fT4', parameterCode: 'FT4', parameter: FT4, parameterName: 'Free T4', unit: 'ng/dL', note: null, factor: 0.0777, decimals: 2 }]);
    const { harness, page } = await open({ parameterLabels: () => of([]), suggestions });
    (harness.routeNativeElement!.querySelector('[data-mapping-suggest] button') as HTMLButtonElement).click();
    harness.detectChanges();
    const added = (page.rows.at(page.rows.length - 1) as { getRawValue(): Record<string, unknown> }).getRawValue();
    expect(added).toMatchObject({ code: 'fT4', parameter: FT4, factor: 0.0777, decimals: 2 });
  });

  it('a server without the list leaves the page as it was', async () => {
    const { harness } = await open({ parameterLabels: () => of([]), seenCodes: () => throwError(() => new Error('404')) });
    expect(harness.routeNativeElement!.querySelector('[data-mapping-seen]')).toBeNull();
    expect(harness.routeNativeElement!.querySelectorAll('[data-mapping-row]').length).toBe(3);
  });
});

describe('the analyser helpers', () => {
  it('reads a value map one pair per line, keeping an "=" inside the value', () => {
    expect(parseValueMap('NEG=Negative\n\n bad line \nPOS = Positive\r\nRATIO=a=b')).toEqual([
      { from: 'NEG', to: 'Negative' },
      { from: 'POS', to: 'Positive' },
      { from: 'RATIO', to: 'a=b' },
    ]);
    expect(formatValueMap([{ from: 'NEG', to: 'Negative' }, { from: 'POS', to: 'Positive' }])).toBe('NEG=Negative\nPOS=Positive');
    expect(formatValueMap(null)).toBe('');
  });

  it('reads a connector as offline when it is switched off or has not reported in two minutes', () => {
    const now = Date.parse('2026-10-12T10:00:00.000Z');
    expect(isConnectorOnline({ isActive: true, lastSeenAt: '2026-10-12T09:59:30.000Z' }, now)).toBe(true);
    expect(isConnectorOnline({ isActive: true, lastSeenAt: '2026-10-12T09:57:59.000Z' }, now)).toBe(false);
    expect(isConnectorOnline({ isActive: false, lastSeenAt: '2026-10-12T09:59:30.000Z' }, now)).toBe(false);
    expect(isConnectorOnline({ isActive: true, lastSeenAt: null }, now)).toBe(false);
  });

  it('colours what needs a person apart from what went through', () => {
    expect(statusColor('applied')).toBe('success');
    expect(statusColor('unmatched_codes')).toBe('warning');
    expect(statusColor('unmatched_sample')).toBe('error');
    expect(statusColor('logged')).toBe('primary');
    expect(statusColor('dismissed')).toBe('neutral');
    expect(statusColor('unread')).toBe('warning');
  });
});

/**
 * A new analyser becomes a SETTING, not a release: the reading tab tries the
 * settings on a real message before they are saved, and a message the
 * connector could not read is sent anyway and links straight back here.
 */
describe('reading an analyser’s results', () => {
  const HL7_INSTRUMENT: InstrumentRow = {
    ...INSTRUMENT,
    protocol: 'hl7',
    hl7: { ...INSTRUMENT.hl7, version: '2.4' },
    mappings: [{ code: 'PRL', parameter: HGB, isActive: true }],
  };
  /** A new analyser's message: a running number in OBX-3, the test's name in OBX-4. */
  const NUMBERED = 'MSH|^~\\&|X|Y|||20261123||ORU^R01|9|P|2.4\rOBR|1||V-00071\rOBX|1|NM|1|PRL|12.5 ng/mL|ng/mL';
  const UNREAD: InstrumentMessageRow = {
    ...MESSAGE,
    _id: '6a0000000000000000000052',
    instrument: HL7_INSTRUMENT._id,
    status: 'unread',
    records: [],
    raw: NUMBERED,
    sampleId: 'V-00071',
    visit: null,
    visitCode: null,
    outcome: { applied: [], unmappedCodes: [], notOrdered: [], refused: [], skipped: [] },
  };

  function openForm(update = vi.fn(() => of({ ...HL7_INSTRUMENT }))) {
    configure(
      [
        ...dialog({ value: HL7_INSTRUMENT._id }),
        { provide: InstrumentsApi, useValue: { presets: () => of([]), get: () => of({ ...HL7_INSTRUMENT }), update } },
        { provide: InstrumentMessagesApi, useValue: { list: () => of({ items: [UNREAD], pagination: null }) } },
      ],
      [{ path: '', children: [] }],
    );
    const fixture = TestBed.createComponent(InstrumentFormModal);
    fixture.detectChanges();
    return fixture;
  }

  it('reads the analyser’s own last message with the settings on screen — and one click fixes the code field', async () => {
    const update = vi.fn(() => of({ ...HL7_INSTRUMENT }));
    const fixture = openForm(update);
    await fixture.whenStable();
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;

    // OBX-3 read as it is: the running number.
    expect(host.querySelector('[data-reading-records] tbody td')?.textContent?.trim()).toBe('1');
    const hint = host.querySelector('[data-reading-hint="codeField"]');
    expect(hint?.textContent).toContain('lis.instruments.reading.numbersIn');
    (hint!.querySelector('button') as HTMLButtonElement).click();
    await fixture.whenStable();
    fixture.detectChanges();

    const modal = fixture.componentInstance as unknown as FormModal;
    expect(modal.form.get('hl7.codeField')?.value).toBe('OBX.4');
    const records = host.querySelector('[data-reading-records]')?.textContent ?? '';
    expect(records).toContain('PRL');
    expect(records).toContain('12.5');
    expect(records).toContain('lis.instruments.reading.mapped');
    expect(host.querySelector('[data-reading-hint="codeField"]')).toBeNull();

    // Saved like any other edit — and that is all a new analyser needs.
    modal.store.save();
    const body = (update.mock.calls[0] as unknown[])[1] as Record<string, any>;
    expect(body['hl7']).toMatchObject({ codeField: 'OBX.4', sampleIdField: 'OBR.3', codeComponent: 1 });
  });

  it('labels each choice with what it reads from the message', async () => {
    const fixture = openForm();
    await fixture.whenStable();
    fixture.detectChanges();
    const modal = fixture.componentInstance as unknown as {
      sampleFieldLabel(field: string, empty: string): string;
      codeFieldLabel(field: string, empty: string): string;
    };
    expect(modal.sampleFieldLabel('OBR.3', '-')).toBe('OBR.3 — V-00071');
    expect(modal.sampleFieldLabel('OBR.2', '-')).toBe('OBR.2 — -');
    expect(modal.codeFieldLabel('OBX.4', '-')).toBe('OBX.4 — PRL');
  });

  it('opens on the reading tab and the very message an unread one linked from, and consumes the link', async () => {
    configure(
      [
        ...dialog({ value: HL7_INSTRUMENT._id }),
        { provide: InstrumentsApi, useValue: { presets: () => of([]), get: () => of({ ...HL7_INSTRUMENT }) } },
        { provide: InstrumentMessagesApi, useValue: { list: () => of({ items: [MESSAGE, UNREAD], pagination: null }) } },
      ],
      [{ path: 'instruments', children: [] }],
    );
    await RouterTestingHarness.create(`/instruments?instrument=${HL7_INSTRUMENT._id}&reading=${UNREAD._id}`);
    const fixture = TestBed.createComponent(InstrumentFormModal);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const tabs = fixture.debugElement.query(By.directive(Tabs)).componentInstance as Tabs;
    expect(tabs.active_index()).toBe(3);
    // The unread message, not the newer one.
    expect(fixture.componentInstance['readingText']()).toBe(NUMBERED);
    expect(TestBed.inject(Router).url).not.toContain('reading=');
    expect(TestBed.inject(Router).url).toContain(`instrument=${HL7_INSTRUMENT._id}`);
  });

  it('a message nothing was read from says so, and links to its analyser’s reading tab', async () => {
    const close = vi.fn();
    configure(dialog({ id: UNREAD._id }, close));
    const navigate = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const fixture = TestBed.createComponent(InstrumentMessageModal);
    fixture.detectChanges();
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.url.endsWith(`/instrument-messages/${UNREAD._id}`))
      .flush(UNREAD);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-message-unread]')).toBeTruthy();
    // Assigning or re-running reads nothing more: the fix is the reading settings.
    expect(host.querySelector('[data-message-actions]')).toBeNull();
    expect((host.querySelector('details') as HTMLDetailsElement).open).toBe(true);

    (host.querySelector('[data-message-fix-reading] button') as HTMLButtonElement).click();
    expect(close).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith(['/instruments'], { queryParams: { instrument: HL7_INSTRUMENT._id, reading: UNREAD._id } });
  });

  it('suggests only what the message proves', () => {
    const hl7 = (text: string, settings: ReadSettings) => readMessage('hl7', text, settings);
    const obx3 = { sampleIdField: 'OBR.3', codeField: 'OBX.3', codeComponent: 1 };

    // A Mindray maps its channel NUMBERS: they are mapped, so no hint.
    const channels = hl7(NUMBERED, obx3);
    expect(readingHints('hl7', obx3, channels, new Set(['1']))).toEqual([]);
    expect(readingHints('hl7', obx3, channels).map((h) => h.key)).toEqual(['codeField']);

    // OBX.4 chosen, and OBX-4 is empty: OBX-3 names the tests.
    const standard = 'MSH|^~\\&|X|Y|||1||ORU^R01|1|P|2.4\rOBR|1|B-1|\rOBX|1|NM|GLU||5.4|mmol/L';
    const obx4 = { ...obx3, codeField: 'OBX.4' };
    expect(readingHints('hl7', obx4, hl7(standard, obx4), new Set())[0].apply).toEqual({ codeField: 'OBX.3' });

    // The tube is not where the settings look, but in OBR.2.
    const sample = readingHints('hl7', obx3, hl7(standard, obx3));
    expect(sample.map((h) => [h.key, h.apply])).toEqual([['sampleIdField', { sampleIdField: 'OBR.2' }]]);

    // An ASTM text with HL7 settings: the protocol is the one thing to say.
    expect(readingHints('hl7', obx3, readMessage('hl7', 'H|\\^&\rL|1|N', obx3))).toEqual([]);
  });
});
