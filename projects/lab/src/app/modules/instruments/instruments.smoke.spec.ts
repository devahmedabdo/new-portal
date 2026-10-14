import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { provideModal } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { routes } from '../../app.routes';
import { ConnectorFormModal } from './connector-form-modal';
import { ConnectorKeyModal } from './connector-key-modal';
import { ConnectorsPage } from './connectors-page';
import { InstrumentsApi } from './data-access/instruments.api';
import {
  CONNECTOR_ONLINE_MS,
  formatValueMap,
  InstrumentMessageRow,
  InstrumentPreset,
  InstrumentRow,
  isConnectorOnline,
  parseValueMap,
  statusColor,
} from './data-access/instruments.models';
import { InstrumentFormModal } from './instrument-form-modal';
import { InstrumentMappingsPage } from './instrument-mappings-page';
import { InstrumentMessageModal } from './instrument-message-modal';
import { InstrumentMessagesPage } from './instrument-messages-page';
import { InstrumentsPage } from './instruments-page';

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
  hl7: { version: '2.3.1', mllp: true, sampleIdField: 'OBR.3', codeComponent: 1, ack: true },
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

    // The analyser's own address is the one thing a preset cannot know.
    modal.form.get('tcp.host')?.setValue(' 192.168.1.40 ');
    modal.store.save();

    expect(create).toHaveBeenCalledTimes(1);
    const body = (create.mock.calls[0] as unknown[])[0] as Record<string, any>;
    expect(body).toMatchObject({
      preset: PRESET.key,
      name: 'Mindray BC-6800',
      discipline: 'hematology',
      direction: 'unidirectional',
      transport: 'tcp',
      tcp: { role: 'client', host: '192.168.1.40', port: 5600 },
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
    expect(body['tcp']).toEqual({ role: 'server', host: null, port: 5100 });
  });
});

describe('the code table', () => {
  async function open(api: Record<string, unknown>) {
    configure(
      [{ provide: InstrumentsApi, useValue: { get: () => of({ ...INSTRUMENT }), ...api } }],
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
  });
});
