import { provideZonelessChangeDetection, Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { routes } from '../../app.routes';
import {
  BackupReport,
  ConnectorStatus,
  DesktopService,
  DesktopPrinters,
  DesktopSettings,
  ServerStatus,
  ServerUpdateStatus,
  SpaceDesktop,
  UpdateStatus,
  canManageBackups,
  canSpaceLink,
  SpaceLinkStatus,
  canUpdate,
  canUpdateServer,
  desktopBridge,
  desktopGuard,
} from '../../core/desktop/desktop';
import { BackupsTab } from './backups-tab';
import { ConnectorTab } from './connector-tab';
import { NetworkTab } from './network-tab';
import { PrintingTab } from './printing-tab';
import { ServerTab } from './server-tab';
import { SettingsTab } from './settings-tab';
import { SpaceLinkTab } from './space-link-tab';
import { ThisPcPage } from './this-pc-page';
import { ThisPcState } from './this-pc.state';
import { UpdatesTab, updateErrorKey } from './updates-tab';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const SETTINGS: DesktopSettings = {
  profile: 'online',
  cloudUrl: 'https://lab.example.com',
  host: { url: '', paired: false },
  serverUrl: '',
  hasKey: true,
  keyHint: 'abcd',
  language: 'ar',
  openAtLogin: true,
  startHidden: false,
  problems: [],
  recovery: null,
  suggestedServer: 'https://lab.example.com/api',
};

const STATUS: ConnectorStatus = {
  state: 'online',
  error: '',
  connector: { name: 'Reception PC' },
  serverUrl: 'https://lab.example.com/api',
  lastSyncAt: '2026-10-26T08:00:00Z',
  queue: 3,
  stats: { sent: 41, dropped: 1 },
  instruments: [
    { id: 'a1', name: 'Mindray BC-30', protocol: 'hl7', transport: 'tcp', line: '192.168.1.40:5100', state: 'connected', error: '', lastMessageAt: '2026-10-26T07:59:00Z' },
    { id: 'a2', name: 'Cobas c111', protocol: 'astm', transport: 'serial', line: 'COM3 @ 9600', state: 'error', error: 'COM3: access denied', lastMessageAt: null },
  ],
  recent: [{ at: '2026-10-26T08:00:00.000Z', line: 'connected to the server', level: 'info' }],
};

const SERVER: ServerStatus = {
  state: 'running',
  api: { restarts: 1 },
  backup: { last: { at: '2026-10-26T01:00:00Z', ok: true } },
  disk: { freeBytes: 12 * 1024 ** 3, low: false },
  gateway: { addresses: ['192.168.1.20'], fingerprint: 'AB:CD', devices: [{ id: '6a3a23fb5248934a9c821ef8', name: 'LAB-PC-2', pairedAt: '2026-10-20T10:00:00Z' }] },
};

const RELEASE = { version: '1.0.2', publishedAt: '2026-11-10T10:00:00Z', file: 'Space-Lab-Setup-1.0.2.exe', size: 250 * 1024 ** 2, notes: { ar: 'إصلاحات الموصّل', en: 'Connector fixes' } };
const update = (over: Partial<UpdateStatus> = {}): UpdateStatus => ({
  state: 'available',
  current: '1.0.1',
  release: RELEASE,
  checkedAt: '2026-11-10T10:05:00Z',
  progress: null,
  error: null,
  ...over,
});

/** The update calls of a shell that updates itself (1.0.1 on), all answering `status`. */
function updating(status: UpdateStatus, install: { ok: boolean; reason?: string } = { ok: true }) {
  const calls: string[] = [];
  const answer = <T>(name: string, value: T) => () => {
    calls.push(name);
    return Promise.resolve(value);
  };
  const bridge: Partial<SpaceDesktop> = {
    updateStatus: answer('updateStatus', status),
    checkUpdate: answer('checkUpdate', status),
    downloadUpdate: answer('downloadUpdate', status),
    installUpdate: answer('installUpdate', install),
    onUpdate: () => () => undefined,
  };
  return { calls, bridge };
}

const serverUpdate = (over: Partial<ServerUpdateStatus> = {}): ServerUpdateStatus => ({
  state: 'available',
  installed: '1.1.0',
  bundled: '1.1.1',
  error: null,
  done: null,
  ...over,
});

/** The server-update calls of a shell that carries a server (D29), answering `status` — then `after` once updated. */
function serverUpdating(status: ServerUpdateStatus, after: ServerUpdateStatus = status) {
  const calls: string[] = [];
  let current = status;
  const bridge: Partial<SpaceDesktop> = {
    serverUpdateStatus: () => {
      calls.push('serverUpdateStatus');
      return Promise.resolve(current);
    },
    updateServer: () => {
      calls.push('updateServer');
      current = after;
      return Promise.resolve({ ok: true });
    },
    onServerUpdate: () => () => undefined,
  };
  return { calls, bridge };
}

/** A stand-in for the shell's bridge, recording what the page asks it. */
function fakeBridge(overrides: Partial<SpaceDesktop> = {}, settings: DesktopSettings = SETTINGS) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record =
    <T>(name: string, answer: T) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return Promise.resolve(answer);
    };
  const bridge: SpaceDesktop = {
    version: 1,
    settings: record('settings', settings),
    saveConnector: record('saveConnector', { ...settings, saveProblems: [], saved: 'saved' as const }),
    savePreferences: record('savePreferences', { ...settings, saveProblems: [] }),
    changeDeployment: record('changeDeployment', { ok: true, settings }),
    status: record('status', STATUS),
    onStatus: () => () => undefined,
    test: record('test', { ok: true, status: 200, connector: 'Reception PC', instruments: 2 }),
    ports: record('ports', [{ path: 'COM3', name: 'USB Serial' }]),
    connection: record('connection', { state: 'connected', label: { ar: 'متصل بالمعمل', en: 'Connected to the laboratory' } }),
    onConnection: () => () => undefined,
    serverStatus: record('serverStatus', SERVER),
    serverMoved: record('serverMoved', null),
    followMove: record('followMove', { ok: true }),
    removeServer: record('removeServer', { ok: false, reason: 'cancelled' }),
    serverAccounts: record('serverAccounts', { ok: true, username: 'owner', sessionsEnded: 2, shown: 'dialog' as const }),
    pair: record('pair', { ok: true, settings: { ...settings, profile: 'client' as const, host: { url: 'https://192.168.1.20:8443', paired: true } } }),
    hostAdmin: record('hostAdmin', { ok: true, shown: 'dialog' as const }),
    openLogs: record('openLogs', ''),
    openSettings: record('openSettings', undefined),
    ...overrides,
  };
  return { bridge, calls };
}

function configure(bridge: SpaceDesktop, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: DesktopService, useValue: { bridge, present: true } },
      ...extra,
    ] as never[],
  });
}

/** Lets the bridge's promises settle, then draws. */
async function settle(fixture: { detectChanges(): void }) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }
}

async function renderPage(bridge: SpaceDesktop) {
  configure(bridge);
  const fixture = TestBed.createComponent(ThisPcPage);
  fixture.detectChanges();
  await settle(fixture);
  return fixture;
}

/** One tab, with the page's state provided as the page provides it. */
async function renderTab<T>(tab: Type<T>, bridge: SpaceDesktop) {
  configure(bridge, [ThisPcState]);
  const state = TestBed.inject(ThisPcState);
  await state.load();
  const fixture = TestBed.createComponent(tab);
  fixture.detectChanges();
  await settle(fixture);
  return { fixture, state };
}

const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';

describe('This PC — the page', () => {
  it('on an online PC: the connector and the settings, no server or network tab', async () => {
    const { bridge } = fakeBridge();
    const fixture = await renderPage(bridge);
    expect(text(fixture)).toContain('lis.thisPc.tabs.connector');
    expect(text(fixture)).toContain('lis.thisPc.tabs.settings');
    expect(text(fixture)).toContain('lis.thisPc.tabs.printing');
    expect(text(fixture)).not.toContain('lis.thisPc.tabs.server');
    expect(text(fixture)).not.toContain('lis.thisPc.tabs.network');
    // The laboratory as this PC reaches it, in the page's language.
    expect(text(fixture)).toContain('متصل بالمعمل');
  });

  it('on a LAN host: the server and the paired PCs too', async () => {
    const { bridge } = fakeBridge({}, { ...SETTINGS, profile: 'host' });
    const fixture = await renderPage(bridge);
    expect(text(fixture)).toContain('lis.thisPc.tabs.server');
    expect(text(fixture)).toContain('lis.thisPc.tabs.network');
  });

  it('says so when the shell will not answer, rather than drawing empty tabs', async () => {
    const { bridge } = fakeBridge({ settings: () => Promise.reject(new Error('settings:get is not available to this page')) });
    const fixture = await renderPage(bridge);
    expect(text(fixture)).toContain('lis.thisPc.unreachable');
    expect(text(fixture)).not.toContain('lis.thisPc.tabs.connector');
  });

  it('a laboratory that moved online: says where, and offers to follow it here', async () => {
    const { bridge, calls } = fakeBridge({}, { ...SETTINGS, profile: 'standalone' });
    bridge.serverMoved = () => Promise.resolve({ stage: 'completed', movedTo: 'https://lab.example.com' });
    const fixture = await renderPage(bridge);
    expect(text(fixture)).toContain('lis.thisPc.moved');
    expect(text(fixture)).toContain('lis.thisPc.followMove');
    expect(calls.some((c) => c.name === 'serverStatus')).toBe(true);
  });
});

describe('This PC — the connector tab', () => {
  it('shows each analyser live, its line as text, and its error', async () => {
    const { bridge } = fakeBridge();
    const { fixture } = await renderTab(ConnectorTab, bridge);
    const rows = fixture.nativeElement.querySelectorAll('[data-analyser]');
    expect(rows.length).toBe(2);
    expect(text(fixture)).toContain('Mindray BC-30');
    expect(text(fixture)).toContain('COM3 @ 9600');
    expect(text(fixture)).toContain('COM3: access denied');
    expect(text(fixture)).toContain('HL7 · TCP');
    expect(text(fixture)).toContain('ASTM · RS-232');
    // The serial ports this PC has.
    expect(text(fixture)).toContain('USB Serial');
  });

  it('saves the server and key it was given — and clears the key field after', async () => {
    const { bridge, calls } = fakeBridge();
    const { fixture } = await renderTab(ConnectorTab, bridge);
    const tab = fixture.componentInstance as unknown as { serverUrl: { setValue(v: string): void }; key: { setValue(v: string): void; value: string }; save(): Promise<void> };
    tab.serverUrl.setValue('https://other.example.com/api');
    tab.key.setValue('lck_new_key_wxyz');
    await tab.save();
    expect(calls.find((c) => c.name === 'saveConnector')?.args).toEqual([{ serverUrl: 'https://other.example.com/api', key: 'lck_new_key_wxyz' }]);
    expect(tab.key.value).toBe('');
  });

  it('says nothing was saved when the person declined the new server in the shell’s dialog', async () => {
    const { bridge } = fakeBridge({ saveConnector: () => Promise.resolve({ ...SETTINGS, saveProblems: [], saved: 'cancelled' as const }) });
    const { fixture } = await renderTab(ConnectorTab, bridge);
    await (fixture.componentInstance as unknown as { save(): Promise<void> }).save();
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.thisPc.connector.serverUnchanged');
  });
});

describe('This PC — the server tab', () => {
  it('shows the server’s own report', async () => {
    const { bridge } = fakeBridge({}, { ...SETTINGS, profile: 'standalone' });
    const { fixture } = await renderTab(ServerTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-server-summary]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.server.states.running');
    expect(text(fixture)).toContain('12.0 GB');
    expect(fixture.nativeElement.querySelector('[data-server-damaged]')).toBeNull();
  });

  it('a server that will not run its changed program files says so, and which', async () => {
    const damaged: ServerStatus = { ...SERVER, state: 'damaged', damaged: { reason: 'changed-file', file: 'api/node_modules/@nestjs/core/index.js', at: '2026-11-05T08:00:00Z' } };
    const { bridge } = fakeBridge({ serverStatus: () => Promise.resolve(damaged) }, { ...SETTINGS, profile: 'standalone' });
    const { fixture } = await renderTab(ServerTab, bridge);
    expect(text(fixture)).toContain('lis.thisPc.server.states.damaged');
    expect(fixture.nativeElement.querySelector('[data-server-damaged]')).toBeTruthy();
  });

  it('never draws a temporary password, even if one were handed back', async () => {
    const { bridge } = fakeBridge(
      // A shell that broke its promise: the page must still show only its own words.
      { serverAccounts: () => Promise.resolve({ ok: true, username: 'owner', sessionsEnded: 2, password: 'Temp-Secret-4931' } as never) },
      { ...SETTINGS, profile: 'standalone' },
    );
    const { fixture } = await renderTab(ServerTab, bridge);
    const tab = fixture.componentInstance as unknown as { username: { setValue(v: string): void }; accounts(a: 'reset'): Promise<void> };
    tab.username.setValue('owner');
    await tab.accounts('reset');
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.thisPc.server.passwordReset');
    expect(text(fixture)).not.toContain('Temp-Secret-4931');
  });

  it('a "no" to Windows or to the shell’s question is not an error', async () => {
    const { bridge } = fakeBridge({ serverAccounts: () => Promise.resolve({ ok: false, reason: 'cancelled' }) }, { ...SETTINGS, profile: 'standalone' });
    const { fixture } = await renderTab(ServerTab, bridge);
    await (fixture.componentInstance as unknown as { accounts(a: 'reset'): Promise<void> }).accounts('reset');
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('[data-accounts-message]')).toBeNull();
  });
});

describe('This PC — the network tab', () => {
  it('lists the paired PCs, and a new code is the shell’s to show', async () => {
    const { bridge, calls } = fakeBridge({}, { ...SETTINGS, profile: 'host' });
    const { fixture } = await renderTab(NetworkTab, bridge);
    expect(fixture.nativeElement.querySelectorAll('[data-device]').length).toBe(1);
    expect(text(fixture)).toContain('LAB-PC-2');
    await (fixture.componentInstance as unknown as { pairNew(): Promise<void> }).pairNew();
    fixture.detectChanges();
    expect(calls.find((c) => c.name === 'hostAdmin')?.args).toEqual(['pair']);
    expect(text(fixture)).toContain('lis.thisPc.network.codeShown');
  });

  // A server installed for this PC only, its licence since changed to the network's: pairing would be
  // refused ("not set up as a LAN host") — the tab offers the switch instead, and no pairing until then.
  const onePcServer = (edition: string): ServerStatus => ({ ...SERVER, license: { state: 'valid', edition }, gateway: { enabled: false } });

  it('a server for this PC only, licensed for the network: offers to serve the other PCs, through the shell', async () => {
    let status = onePcServer('offline-host');
    const served = { ...SERVER, license: { state: 'valid', edition: 'offline-host' }, gateway: { enabled: true, addresses: ['192.168.1.20:8443'], devices: [] } };
    const { bridge, calls } = fakeBridge(
      {
        serverStatus: () => Promise.resolve(status),
        serveNetwork: () => {
          calls.push({ name: 'serveNetwork', args: [] });
          status = served;
          return Promise.resolve({ ok: true, port: 8443, settings: { ...SETTINGS, profile: 'host' as const } });
        },
      },
      { ...SETTINGS, profile: 'host' },
    );
    const { fixture } = await renderTab(NetworkTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-serve-network-button]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.serveNetwork.onePc');
    expect(text(fixture)).not.toContain('lis.thisPc.network.pairNew');
    (fixture.nativeElement.querySelector('[data-serve-network-button] button') as HTMLButtonElement | null)?.click();
    await settle(fixture);
    expect(calls.some((c) => c.name === 'serveNetwork')).toBe(true);
    expect(text(fixture)).toContain('lis.thisPc.serveNetwork.done');
    expect(text(fixture)).toContain('lis.thisPc.network.pairNew');
    expect(text(fixture)).toContain('192.168.1.20:8443');
  });

  it('a licence for one PC: says what to ask for, and offers nothing that would be refused', async () => {
    const { bridge } = fakeBridge({ serverStatus: () => Promise.resolve(onePcServer('offline-standalone')), serveNetwork: () => Promise.resolve({ ok: true }) }, { ...SETTINGS, profile: 'host' });
    const { fixture } = await renderTab(NetworkTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-serve-network-licence]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-serve-network-button]')).toBeNull();
  });

  it('on the server tab of a standalone PC too — where there is no Paired PCs tab yet', async () => {
    const { bridge } = fakeBridge({ serverStatus: () => Promise.resolve(onePcServer('offline-host')), serveNetwork: () => Promise.resolve({ ok: true }) }, { ...SETTINGS, profile: 'standalone' });
    const { fixture } = await renderTab(ServerTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-serve-network-card] [data-serve-network-button]')).toBeTruthy();
  });
});

describe('This PC — the settings tab', () => {
  it('online: changes the deployment through the shell, which asks first', async () => {
    const { bridge, calls } = fakeBridge();
    const { fixture } = await renderTab(SettingsTab, bridge);
    const tab = fixture.componentInstance as unknown as { form: { patchValue(v: object): void }; save(): Promise<void> };
    tab.form.patchValue({ cloudUrl: 'https://other-lab.example.com' });
    await tab.save();
    expect(calls.find((c) => c.name === 'changeDeployment')?.args).toEqual([{ profile: 'online', cloudUrl: 'https://other-lab.example.com' }]);
  });

  it('a PC of a server on the network: pairs with the address and code, then forgets the code', async () => {
    const { bridge, calls } = fakeBridge();
    const { fixture } = await renderTab(SettingsTab, bridge);
    const tab = fixture.componentInstance as unknown as { form: { patchValue(v: object): void; controls: { code: { value: string } } }; save(): Promise<void> };
    tab.form.patchValue({ profile: 'client', hostUrl: 'https://192.168.1.20:8443', code: 'ABCD-EFGH-JKLM' });
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.thisPc.settings.pairingCode');
    await tab.save();
    expect(calls.find((c) => c.name === 'pair')?.args).toEqual(['https://192.168.1.20:8443', 'ABCD-EFGH-JKLM']);
    expect(tab.form.controls.code.value).toBe('');
  });

  it('a server where none is installed: says the settings window opened to install it', async () => {
    const { bridge } = fakeBridge({ changeDeployment: () => Promise.resolve({ ok: false, reason: 'not-installed' }) });
    const { fixture } = await renderTab(SettingsTab, bridge);
    const tab = fixture.componentInstance as unknown as { form: { patchValue(v: object): void }; save(): Promise<void> };
    tab.form.patchValue({ profile: 'standalone' });
    await tab.save();
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.thisPc.settings.notInstalled');
  });

  it('a preference is saved as it is switched', async () => {
    const { bridge, calls } = fakeBridge();
    const { fixture } = await renderTab(SettingsTab, bridge);
    (fixture.componentInstance as unknown as { startHidden: { setValue(v: boolean): void } }).startHidden.setValue(true);
    await settle(fixture);
    expect(calls.find((c) => c.name === 'savePreferences')?.args).toEqual([{ openAtLogin: true, startHidden: true }]);
  });
});

describe('This PC — the printing tab (D31)', () => {
  const PRINTERS = [
    { name: 'HP LaserJet M211', displayName: 'HP LaserJet M211', description: '' },
    { name: 'ZDesigner GK420t', displayName: 'Zebra GK420t', description: '' },
  ];

  /** A shell that prints straight to a printer, with `chosen` saved — by default as a shell from before the invoice kind saved it. */
  function printing(chosen: Partial<DesktopPrinters> = { report: '', labels: '' }) {
    const settings = { ...SETTINGS, printers: chosen as DesktopPrinters };
    return fakeBridge(
      {
        printers: () => Promise.resolve(PRINTERS),
        savePrinters: (printers) => {
          calls.push({ name: 'savePrinters', args: [printers] });
          return Promise.resolve({ ...settings, printers, saveProblems: [] });
        },
        print: () => Promise.resolve({ printed: true, printer: 'HP LaserJet M211' }),
      },
      settings,
    );
  }
  let calls: { name: string; args: unknown[] }[] = [];

  it('a choice per kind of job, "ask every time" first, saved through the shell', async () => {
    calls = [];
    const { bridge } = printing();
    const { fixture } = await renderTab(PrintingTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-printing-kind="report"]')).toBeTruthy();
    expect(host.querySelector('[data-printing-kind="labels"]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.printing.kinds.report');
    expect(text(fixture)).toContain('lis.thisPc.printing.kinds.labels');
    // The client's invoice: its own printer, usually a receipt printer.
    expect(host.querySelector('[data-printing-kind="invoice"]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.printing.kinds.invoice');

    const tab = fixture.componentInstance as unknown as { form: { controls: { report: { setValue(v: string): void } } }; save(): Promise<boolean> };
    tab.form.controls.report.setValue('HP LaserJet M211');
    expect(await tab.save()).toBe(true);
    await settle(fixture);
    // Saved before the invoice kind, the shell sent none: it goes back as 'ask'.
    expect(calls.find((c) => c.name === 'savePrinters')?.args).toEqual([{ report: 'HP LaserJet M211', labels: '', invoice: '' }]);
    expect(text(fixture)).toContain('lis.thisPc.saved');
  });

  it('a printer chosen that this PC no longer has: kept, marked, and said — not silently replaced', async () => {
    const { bridge } = printing({ report: 'Old office printer', labels: 'ZDesigner GK420t' });
    const { fixture } = await renderTab(PrintingTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-printing-missing]').length).toBe(1);
    expect(text(fixture)).toContain('lis.thisPc.printing.missingHint');
  });

  it('a shell from before printing: says to update it, and offers nothing that would fail', async () => {
    const { bridge } = fakeBridge();
    const { fixture } = await renderTab(PrintingTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-printing-old-shell]')).toBeTruthy();
    expect(host.querySelector('form')).toBeNull();
  });
});

describe('This PC — Space Link (D38)', () => {
  const LINK: SpaceLinkStatus = {
    enabled: true,
    allowed: true,
    address: 'https://alnour.link.spacea.dev',
    state: 'connected',
    reason: null,
    since: '2026-12-02T09:00:00Z',
    connectedAt: '2026-12-02T09:00:00Z',
    devices: [{ id: '6a3a23fb5248934a9c821ef9', name: 'iPhone', pairedAt: '2026-12-01T10:00:00Z', lastSeenAt: '2026-12-02T08:30:00Z' }],
    maxDevices: 50,
  };

  /** A server PC whose shell switches Space Link, its server reporting `link` (or none: an older server). */
  function linking(link: SpaceLinkStatus | undefined, answers: { switch?: { ok: boolean; reason?: string }; admin?: { ok: boolean; reason?: string } } = {}) {
    const calls: { name: string; args: unknown[] }[] = [];
    const answer =
      <T>(name: string, value: T) =>
      (...args: unknown[]) => {
        calls.push({ name, args });
        return Promise.resolve(value);
      };
    const { bridge } = fakeBridge(
      {
        serverStatus: () => Promise.resolve({ ...SERVER, ...(link ? { link } : {}) }),
        switchSpaceLink: answer('switchSpaceLink', answers.switch ?? { ok: true, enabled: true }),
        spaceLinkAdmin: answer('spaceLinkAdmin', answers.admin ?? { ok: true, shown: 'dialog' }),
      },
      { ...SETTINGS, profile: 'standalone' },
    );
    return { bridge, calls };
  }

  it('the page has the tab on a server PC with a shell that switches it — and not without one', async () => {
    const { bridge } = linking(LINK);
    expect(canSpaceLink(bridge)).toBe(true);
    expect(text(await renderPage(bridge))).toContain('lis.thisPc.tabs.link');
    const older = fakeBridge({}, { ...SETTINGS, profile: 'standalone' }).bridge;
    expect(canSpaceLink(older)).toBe(false);
    expect(text(await renderPage(older))).not.toContain('lis.thisPc.tabs.link');
  });

  it('connected: says so, shows the address and the devices, and links another through the shell', async () => {
    const { bridge, calls } = linking(LINK);
    const { fixture } = await renderTab(SpaceLinkTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-link-state]')?.getAttribute('data-state')).toBe('connected');
    expect(host.querySelector('[data-link-address]')?.textContent).toBe('https://alnour.link.spacea.dev');
    expect(host.querySelectorAll('[data-link-device]').length).toBe(1);
    expect(host.querySelector('[data-link-off]')).toBeTruthy();
    (host.querySelector('[data-link-pair] button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(calls.map((c) => c.name)).toContain('spaceLinkAdmin');
    expect(calls.find((c) => c.name === 'spaceLinkAdmin')?.args).toEqual(['pair']);
    // The code is the shell's to show: the page only says where it is.
    expect(host.querySelector('[data-link-message]')?.textContent).toContain('lis.thisPc.link.codeShown');
  });

  it('off: one button switches it on, through the shell; no device can be linked until then', async () => {
    const { bridge, calls } = linking({ ...LINK, enabled: false, state: 'off', reason: 'switched-off', connectedAt: null, devices: [] });
    const { fixture } = await renderTab(SpaceLinkTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-link-pair]')).toBeNull();
    expect(host.querySelector('[data-link-no-devices]')).toBeTruthy();
    (host.querySelector('[data-link-on] button') as HTMLButtonElement).click();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'switchSpaceLink')?.args).toEqual([true]);
  });

  it('says until when the yearly subscription runs, when the licence gives it a day', async () => {
    const dated = await renderTab(SpaceLinkTab, linking({ ...LINK, until: '2027-06-30T23:59:59.999Z' }).bridge);
    expect((dated.fixture.nativeElement as HTMLElement).querySelector('[data-link-until]')?.textContent).toContain('lis.thisPc.link.until');
    const undated = await renderTab(SpaceLinkTab, linking(LINK).bridge);
    expect((undated.fixture.nativeElement as HTMLElement).querySelector('[data-link-until]')).toBeNull();
  });

  it('a licence without it says what to ask for, and offers no switch that would be refused', async () => {
    const { bridge } = linking({ ...LINK, enabled: false, allowed: false, state: 'off', reason: 'not-included', devices: [] });
    const { fixture } = await renderTab(SpaceLinkTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-link-not-included]')).toBeTruthy();
    expect(host.querySelector('[data-link-on]')).toBeNull();
  });

  it('refused by the platform, or not reaching it: says why in words', async () => {
    const clock = await renderTab(SpaceLinkTab, linking({ ...LINK, state: 'refused', reason: 'clock', connectedAt: null }).bridge);
    expect(text(clock.fixture)).toContain('lis.thisPc.link.refused.clock');
    const offline = await renderTab(SpaceLinkTab, linking({ ...LINK, state: 'unreachable', reason: 'ENOTFOUND', connectedAt: null }).bridge);
    expect(text(offline.fixture)).toContain('lis.thisPc.link.state.unreachable');
  });

  it('a server from before 1.1.19 reports no link: says to update it', async () => {
    const { fixture } = await renderTab(SpaceLinkTab, linking(undefined).bridge);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-link-update]')).toBeTruthy();
  });
});

describe('This PC — the Branch tab (D40)', () => {
  const VIEW = {
    enabled: true as const,
    phase: 'syncing' as const,
    writable: true,
    onItsOwn: false,
    laboratory: { id: '6a3a23fb5248934a9c821ef8', code: 'alnour' },
    name: null,
    branch: { id: '6a3a23fb5248934a9c821ef9', code: 'MAADI' },
    main: { reachable: true, lastContactAt: '2026-12-12T08:00:00Z', unreachableSince: null },
    link: { through: true, linked: true, at: '2026-12-11T10:00:00Z' },
    licence: { state: 'valid', linkUntil: '2027-12-11T00:00:00Z', expiresAt: null, maySync: true },
    firstSyncedAt: '2026-12-11T10:05:00Z',
    syncedAt: '2026-12-12T08:00:00Z',
    snapshot: null,
    pending: 3,
    filesWaiting: 0,
    sent: { applied: 10, same: 0, conflict: 0, refused: 0 },
    lastPush: null,
    removed: null,
    error: null,
  };
  const branchCalls = (installed: boolean) => ({
    branchStatus: () => Promise.resolve({ installed, laboratory: installed ? { id: VIEW.laboratory.id, code: 'alnour', name: 'النور' } : null, view: installed ? VIEW : null }),
    activateBranch: () => Promise.resolve({ ok: true as const, branch: VIEW }),
    linkBranch: () => Promise.resolve({ ok: true as const, status: 200, body: VIEW }),
    mainBranches: () => Promise.resolve({ ok: true as const, status: 200, body: [] }),
    registerBranch: () => Promise.resolve({ ok: true as const, status: 201, body: {} }),
    syncBranch: () => Promise.resolve({ ok: true as const, status: 200, body: VIEW }),
  });

  it('a branch server on this PC: the tab, with how it syncs — and none on a PC without one, or with a shell from before', async () => {
    const here = fakeBridge(branchCalls(true), { ...SETTINGS, profile: 'host' }).bridge;
    const fixture = await renderPage(here);
    expect(text(fixture)).toContain('lis.thisPc.tabs.branch');
    expect(text(await renderPage(fakeBridge(branchCalls(false), { ...SETTINGS, profile: 'host' }).bridge))).not.toContain('lis.thisPc.tabs.branch');
    expect(text(await renderPage(fakeBridge({}, { ...SETTINGS, profile: 'host' }).bridge))).not.toContain('lis.thisPc.tabs.branch');
  });

  it('Space Link off on a branch server says why: it goes through the main’s', async () => {
    const { bridge } = fakeBridge(
      { serverStatus: () => Promise.resolve({ ...SERVER, link: { enabled: false, allowed: true, address: null, state: 'off', reason: 'branch', since: null, connectedAt: null, devices: [], maxDevices: 0 } }), switchSpaceLink: () => Promise.resolve({ ok: true }), spaceLinkAdmin: () => Promise.resolve({ ok: true }) },
      { ...SETTINGS, profile: 'host' },
    );
    const { fixture } = await renderTab(SpaceLinkTab, bridge);
    expect(text(fixture)).toContain('lis.thisPc.link.off.branch');
  });
});

describe('This PC — the backups tab (D34)', () => {
  const REPORT: BackupReport = {
    enabled: true,
    every: 'daily',
    time: '02:30',
    weekday: 5,
    keep: 14,
    last: { at: '2026-11-26T07:05:00Z', ok: true },
    next: '2026-11-27T00:30:00Z',
    running: false,
    requested: false,
    destinations: [
      { id: 'usb', kind: 'folder', path: 'E:\\Space Lab backups', keep: 7, last: { checkedAt: '2026-11-26T07:06:00Z', ok: false, reason: 'not-connected', file: null, copiedAt: null } },
      { id: 'gdrive', kind: 'gdrive', keep: 14, account: 'lab@example.com', last: { checkedAt: '2026-11-26T07:07:00Z', ok: true, file: 'space-lab-x.slbackup', copiedAt: '2026-11-26T07:07:00Z', count: 3 } },
    ],
    drive: { account: 'lab@example.com', listedAt: '2026-11-26T07:07:00Z', backups: [{ id: 'drive-file-1', name: 'space-lab-x.slbackup', size: 4_000_000, at: '2026-11-26T07:05:00Z' }] },
  };
  const ITEMS = [
    { id: 'b1', source: 'local' as const, where: '', name: 'space-lab-a.slbackup', size: 3_000_000, at: '2026-11-26T07:05:00Z' },
    { id: 'b2', source: 'gdrive' as const, where: 'lab@example.com', name: 'space-lab-x.slbackup', size: 4_000_000, at: '2026-11-25T07:05:00Z' },
  ];

  /** A server PC whose shell manages backups (D34), recording what the tab asks. */
  function backingUp(view: { ok: boolean; reason?: string; version: string | null } = { ok: true, version: '1.1.11' }) {
    const calls: { name: string; args: unknown[] }[] = [];
    const answer =
      <T>(name: string, value: T) =>
      (...args: unknown[]) => {
        calls.push({ name, args });
        return Promise.resolve(value);
      };
    const { bridge } = fakeBridge(
      {
        serverStatus: () => Promise.resolve({ ...SERVER, backup: REPORT }),
        backups: answer('backups', { ...view, backup: REPORT }),
        saveBackups: answer('saveBackups', { ok: true }),
        backUpNow: answer('backUpNow', { ok: true }),
        chooseBackupFolder: answer('chooseBackupFolder', { ok: true, path: 'F:\\Space Lab backups', sameDisk: false }),
        linkGoogleDrive: answer('linkGoogleDrive', { ok: true, account: 'lab@example.com' }),
        unlinkGoogleDrive: answer('unlinkGoogleDrive', { ok: true }),
        restorableBackups: answer('restorableBackups', { ok: true, items: ITEMS }),
        chooseBackupFile: answer('chooseBackupFile', { ok: false, reason: 'cancelled' }),
        restoreBackup: answer('restoreBackup', { ok: true, documents: 1200 }),
      },
      { ...SETTINGS, profile: 'standalone' },
    );
    return { bridge, calls };
  }

  it('the page has the tab on a server PC with a shell that manages backups — and not without one', async () => {
    const { bridge } = backingUp();
    expect(canManageBackups(bridge)).toBe(true);
    expect(text(await renderPage(bridge))).toContain('lis.thisPc.tabs.backups');
    const older = fakeBridge({}, { ...SETTINGS, profile: 'standalone' }).bridge;
    expect(canManageBackups(older)).toBe(false);
    expect(text(await renderPage(older))).not.toContain('lis.thisPc.tabs.backups');
  });

  it('shows the schedule, each place and how its last copy went; saves what was changed through the shell', async () => {
    const { bridge, calls } = backingUp();
    const { fixture } = await renderTab(BackupsTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-backup-place="folder"] [data-backup-round="not-connected"]')).toBeTruthy();
    expect(host.querySelector('[data-backup-place="gdrive"] [data-backup-round="ok"]')).toBeTruthy();
    expect(host.querySelector('[data-backup-link-drive]')).toBeNull(); // linked already
    expect(host.querySelectorAll('[data-restorable]').length).toBe(2);

    const tab = fixture.componentInstance as unknown as {
      form: { controls: { every: { setValue(v: string): void } }; markAsDirty(): void };
      save(): Promise<void>;
      addFolder(): Promise<void>;
    };
    await tab.addFolder();
    tab.form.controls.every.setValue('12h');
    tab.form.markAsDirty();
    await tab.save();
    await settle(fixture);
    const saved = calls.find((c) => c.name === 'saveBackups')?.args[0] as { every: string; destinations: { kind: string; path?: string }[] };
    expect(saved.every).toBe('12h');
    expect(saved.destinations.map((d) => d.kind)).toEqual(['folder', 'gdrive', 'folder']);
    expect(saved.destinations[2].path).toBe('F:\\Space Lab backups');
    expect(host.querySelector('[data-backup-message]')?.textContent).toContain('lis.thisPc.backups.saved');
  });

  it('restores the backup picked, with the passphrase typed — the shell asks, then Windows', async () => {
    const { bridge, calls } = backingUp();
    const { fixture } = await renderTab(BackupsTab, bridge);
    const tab = fixture.componentInstance as unknown as { pick(b: unknown): void; passphrase: { setValue(v: string): void }; restore(): Promise<void> };
    tab.pick(ITEMS[1]);
    tab.passphrase.setValue('blue-river-seven-tables');
    await tab.restore();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'restoreBackup')?.args[0]).toEqual({ id: 'b2', passphrase: 'blue-river-seven-tables' });
    expect(text(fixture)).toContain('lis.thisPc.backups.restored');
  });

  it('a server from before 1.1.11: says to update it, and offers no settings that would be refused', async () => {
    const { bridge } = backingUp({ ok: false, reason: 'update-server', version: '1.1.10' });
    const { fixture } = await renderTab(BackupsTab, bridge);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-backups-unavailable]')?.textContent).toContain('lis.thisPc.backups.unavailable.update-server');
    expect(host.querySelector('form')).toBeNull();
    expect(host.querySelector('[data-backup-now]')).toBeNull();
  });
});

describe('This PC — the updates tab', () => {
  it('a release found: its version, its notes in the page’s language, and a download that asks the shell', async () => {
    const shell = updating(update());
    const { bridge } = fakeBridge(shell.bridge);
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-update-state="available"]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.updates.available');
    expect(text(fixture)).toContain('إصلاحات الموصّل');
    (fixture.componentInstance as unknown as { download(): void }).download();
    await settle(fixture);
    expect(shell.calls).toContain('downloadUpdate');
  });

  it('downloading: a bar that moves with what arrived', async () => {
    const shell = updating(update({ state: 'downloading', progress: { received: 100 * 1024 ** 2, total: 250 * 1024 ** 2 } }));
    const { bridge } = fakeBridge(shell.bridge);
    const { fixture } = await renderTab(UpdatesTab, bridge);
    const bar = fixture.nativeElement.querySelector('[data-update-state="downloading"] .bg-primary-500') as HTMLElement;
    expect(bar.style.width).toBe('40%');
  });

  it('downloaded: install goes to the shell, and a "no" in its dialog is not an error', async () => {
    const shell = updating(update({ state: 'ready' }), { ok: false, reason: 'cancelled' });
    const { bridge } = fakeBridge(shell.bridge);
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(text(fixture)).toContain('lis.thisPc.updates.install');
    await (fixture.componentInstance as unknown as { install(): Promise<void> }).install();
    fixture.detectChanges();
    expect(shell.calls).toContain('installUpdate');
    expect(text(fixture)).not.toContain('lis.thisPc.updates.installFailed');
  });

  it('up to date: says so, and looks again on request', async () => {
    const shell = updating(update({ state: 'up-to-date', release: null }));
    const { bridge } = fakeBridge(shell.bridge);
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-update-state="up-to-date"]')).toBeTruthy();
    (fixture.componentInstance as unknown as { check(): void }).check();
    await settle(fixture);
    expect(shell.calls).toContain('checkUpdate');
  });

  it('a release the shell refused is said to be unsigned, not "try again"', () => {
    expect(updateErrorKey({ during: 'check', reason: 'bad-signature' })).toBe('refused');
    expect(updateErrorKey({ during: 'check', reason: 'unknown-key' })).toBe('refused');
    expect(updateErrorKey({ during: 'check', reason: 'unreachable' })).toBe('checkUnreachable');
    expect(updateErrorKey({ during: 'check', reason: 'http-502' })).toBe('checkUnreachable');
    expect(updateErrorKey({ during: 'download', reason: 'unreachable' })).toBe('downloadStopped');
    expect(updateErrorKey({ during: 'download', reason: 'mismatch' })).toBe('mismatch');
    expect(updateErrorKey({ during: 'download', reason: 'write' })).toBe('failed');
  });

  it('a server PC whose app carries a newer server: the versions, and an update that goes to the shell', async () => {
    const shell = updating(update({ state: 'up-to-date', release: null }));
    const server = serverUpdating(serverUpdate(), serverUpdate({ state: 'none', installed: '1.1.1', done: { from: '1.1.0', to: '1.1.1' } }));
    const { bridge } = fakeBridge({ ...shell.bridge, ...server.bridge }, { ...SETTINGS, profile: 'standalone' });
    expect(canUpdateServer(bridge)).toBe(true);
    const { fixture, state } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-server-update-state="available"]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.updates.server.available');
    expect(state.updateWaiting()).toBe(true);
    await (fixture.componentInstance as unknown as { updateServer(): Promise<void> }).updateServer();
    await settle(fixture);
    expect(server.calls).toContain('updateServer');
    expect(fixture.nativeElement.querySelector('[data-server-update-state="done"]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-server-update-state="available"]')).toBeNull();
  });

  it('a server update that rolled back says the previous version is back, and still offers it', async () => {
    const shell = updating(update({ state: 'up-to-date', release: null }));
    const server = serverUpdating(serverUpdate({ error: { reason: 'rolled-back', message: 'no answer' } }));
    const { bridge } = fakeBridge({ ...shell.bridge, ...server.bridge }, { ...SETTINGS, profile: 'host' });
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-server-update-state="error"]')?.textContent).toContain('lis.thisPc.updates.server.rolledBack');
    expect(fixture.nativeElement.querySelector('[data-server-update-state="available"]')).toBeTruthy();
  });

  it('a light server this one cannot take says the full installer is needed — not "up to date", and no button', async () => {
    const shell = updating(update({ state: 'up-to-date', release: null }));
    const server = serverUpdating(serverUpdate({ state: 'none', installed: '1.1.6', bundled: '1.1.9', needsFull: 'updater-too-old' }));
    const { bridge } = fakeBridge({ ...shell.bridge, ...server.bridge }, { ...SETTINGS, profile: 'host' });
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-server-update-state="needs-full"]')?.textContent).toContain('lis.thisPc.updates.server.needsFull');
    expect(fixture.nativeElement.querySelector('[data-server-update-state="none"]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-server-update-state="available"]')).toBeNull();
  });

  it('no server section on a PC without a server, nor on a shell that cannot update one', async () => {
    const shell = updating(update({ state: 'up-to-date', release: null }));
    const server = serverUpdating(serverUpdate());
    const online = fakeBridge({ ...shell.bridge, ...server.bridge });
    const first = await renderTab(UpdatesTab, online.bridge);
    expect(first.fixture.nativeElement.querySelector('[data-server-update]')).toBeNull();
    expect(server.calls).not.toContain('serverUpdateStatus');
    expect(first.state.updateWaiting()).toBe(false);

    const older = fakeBridge(shell.bridge, { ...SETTINGS, profile: 'standalone' });
    expect(canUpdateServer(older.bridge)).toBe(false);
    const second = await renderTab(UpdatesTab, older.bridge);
    expect(second.fixture.nativeElement.querySelector('[data-server-update]')).toBeNull();
  });

  it('a shell from before updates: says it cannot update itself, and offers the installer', async () => {
    const { bridge } = fakeBridge();
    expect(canUpdate(bridge)).toBe(false);
    const { fixture } = await renderTab(UpdatesTab, bridge);
    expect(fixture.nativeElement.querySelector('[data-update-legacy]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.thisPc.updates.legacy');
  });

  it('the page shows the tab on every kind of PC', async () => {
    for (const profile of ['online', 'standalone', 'client'] as const) {
      const { bridge } = fakeBridge(updating(update()).bridge, { ...SETTINGS, profile });
      const fixture = await renderPage(bridge);
      expect(text(fixture)).toContain('lis.thisPc.tabs.updates');
    }
  });
});

describe('only in the desktop app', () => {
  it('knows the bridge only when it is one this app speaks', () => {
    expect(desktopBridge(undefined)).toBeNull();
    expect(desktopBridge({})).toBeNull();
    expect(desktopBridge({ spaceDesktop: { version: 2 } as SpaceDesktop })).toBeNull();
    const { bridge } = fakeBridge();
    expect(desktopBridge({ spaceDesktop: bridge })).toBe(bridge);
  });

  it('the route does not match in a browser', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: DesktopService, useValue: { bridge: null, present: false } }] });
    expect(TestBed.runInInjectionContext(() => desktopGuard({} as Route, []))).toBe(false);
  });

  it('both /this-pc routes are behind the desktop guard', () => {
    const found: Route[] = [];
    const walk = (list: Route[]) => {
      for (const route of list) {
        if (route.path === 'this-pc') found.push(route);
        if (route.children) walk(route.children);
      }
    };
    walk(routes);
    expect(found).toHaveLength(2);
    for (const route of found) expect(route.canMatch).toContain(desktopGuard);
  });
});

/**
 * Every `lis.thisPc.*` key this page names exists, as a string, in both
 * bundles — a missing one is printed as its own name, silently. The keys
 * built from a value (a state, a reason) are listed here in full.
 */
describe('This PC — its words', () => {
  const sources = {
    ...((import.meta as any).glob('./*.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    ...((import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  };
  const literal = new Set<string>();
  for (const text of Object.values(sources)) {
    for (const match of text.matchAll(/['`](lis\.thisPc\.[A-Za-z0-9.-]+[A-Za-z0-9])['`]/g)) literal.add(match[1]);
  }
  const family = (prefix: string, names: string[]) => names.map((name) => `lis.thisPc.${prefix}.${name}`);
  const built = [
    ...family('tabs', ['connector', 'server', 'network', 'settings', 'updates', 'backups', 'link']),
    ...family('link.refused', ['not-included', 'expired', 'licence', 'clock', 'no-licence', 'other']),
    ...family('link.off', ['switched-off', 'not-included', 'damaged', 'moved', 'no-lab-build']),
    ...family('link.failed', ['cancelled', 'no-server', 'update-server', 'link-off', 'failed']),
    ...family('backups.everyOptions', ['6h', '12h', 'daily', 'weekly']),
    ...family('backups.weekdays', ['0', '1', '2', '3', '4', '5', '6']),
    ...family('backups.round', ['ok', 'waiting', 'not-connected', 'not-linked', 'relink', 'full', 'unreachable', 'failed']),
    ...family('backups.sources', ['local', 'before-update', 'before-move-online', 'before-uninstall', 'folder', 'file', 'gdrive']),
    ...family('backups.unavailable', ['update-server', 'other']),
    ...family('backups.refused', ['folder-not-chosen', 'update-server', 'not-server', 'no-server', 'not-offered', 'unreachable', 'timeout', 'refused', 'bad-passphrase', 'unknown-backup', 'inside-server', 'not-a-drive', 'invalid', 'failed']),
    ...family('updates.errors', ['checkUnreachable', 'refused', 'downloadStopped', 'mismatch', 'failed']),
    ...family('recovery', ['backup', 'reset']),
    ...family('fields', ['profile', 'cloudUrl', 'hostUrl', 'serverUrl']),
    ...family('problems', ['required', 'invalid-url', 'unsupported-scheme', 'https-required', 'credentials-in-url', 'profile-unavailable', 'unknown-profile', 'invalid']),
    ...family('connector.states', ['online', 'offline', 'unauthorized', 'unpaid', 'not-configured', 'starting', 'stopped']),
    ...family('connector.lineStates', ['unknown', 'connected', 'listening', 'disconnected', 'error']),
    ...family('connector', ['testOk', 'testMissing', 'testUnauthorized', 'testUnpaid', 'testFailed']),
    ...family('server.states', ['running', 'degraded', 'starting', 'stopping']),
    ...family('server.accountsFailed', ['not-installed', 'bad-username', 'needs-update', 'failed']),
    ...family('server', ['adminAdded', 'passwordReset']),
    ...family('network.failed', ['cancelled', 'no-server', 'failed']),
    ...family('serveNetwork.refused', ['licence', 'update-server', 'failed']),
    ...family('settings.profiles', ['online', 'standalone', 'host', 'client']),
    ...family('settings.profileHints', ['online', 'standalone', 'host', 'client']),
    ...family('settings.pairFailed', ['wrong-code', 'no-code', 'host-not-proved', 'device-limit', 'too-many-attempts', 'https-required', 'cancelled', 'unreachable']),
  ];

  const at = (bundle: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('reads its sources (or this check checks nothing)', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(10);
    expect(literal.size).toBeGreaterThan(40);
  });

  it('finds every key it names in both bundles', () => {
    const missing: string[] = [];
    // A prefix a template completes with a value (`'lis.thisPc.connector.states.' + state`) is checked by its family above.
    for (const key of [...literal].filter((key) => !key.endsWith('.')).concat(built)) {
      for (const [lang, bundle] of [['en', enBundle], ['ar', arBundle]] as const) {
        const value = at(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
