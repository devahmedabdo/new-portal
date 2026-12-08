import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Route } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { routes } from '../../app.routes';
import { ConnectorStatus, DataPlace, DesktopSettings, FoundLaboratory, InstallInfo, RecoverySheet, ServerStatus, SetupBridge, SetupService, setupBridge, setupGuard } from '../../core/desktop/desktop';
import { PrintService } from '../../core/print/print.service';
import { InstallPanel, diskSize } from './install-panel';
import { SetupContinued } from './setup-continued';
import { SetupDone } from './setup-done';
import { SetupPage } from './setup-page';
import { Continued, Finished, SetupState } from './setup.state';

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
  hasKey: false,
  keyHint: '',
  language: 'ar',
  openAtLogin: false,
  startHidden: false,
  problems: [],
  recovery: null,
  suggestedServer: 'https://lab.example.com/api',
};
const FRESH: DesktopSettings = { ...SETTINGS, profile: null, cloudUrl: '' };
const STATUS: ConnectorStatus = {
  state: 'not-configured',
  error: '',
  connector: null,
  serverUrl: '',
  lastSyncAt: null,
  queue: 4,
  stats: { sent: 0, dropped: 0 },
  instruments: [],
  recent: [],
};
const NOT_INSTALLED: InstallInfo = { installed: false, media: null, mongods: [{ binary: 'C:\\MongoDB\\bin\\mongod.exe', version: '8.0.4' }] };
const SHEET: RecoverySheet = {
  laboratory: { id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', name: { ar: 'النور', en: 'Al-Noor' } },
  username: 'owner',
  backupUsername: 'backup',
  backupPassword: 'K7QM-2XD4-B3HT-9RWY',
  passphrase: 'A1B2-C3D4-E5F6-G7H8-J9K0-MNPQ',
};
const ACTIVATION_KEY = 'SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81';
/** A laboratory's data found on D: (D39) — Windows reinstalled over a PC whose data sat there. */
const FOUND: FoundLaboratory = { folder: 'D:\\SpaceLab\\server', id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', lastSeen: '2026-12-05T08:30:00.000Z' };
const WINDOWS_DRIVE: DataPlace = { letter: 'C:', label: '', freeBytes: 40 * 1024 ** 3, sizeBytes: 240 * 1024 ** 3, system: true, folder: 'C:\\ProgramData\\SpaceLab\\server', found: null };
const DATA_DRIVE: DataPlace = { letter: 'D:', label: 'Data', freeBytes: 98 * 1024 ** 3, sizeBytes: 210 * 1024 ** 3, system: false, folder: 'D:\\SpaceLab\\server', found: null };
/** Two drives, the shell picking D: — nothing on either yet. */
const TWO_DRIVES: InstallInfo = { ...NOT_INSTALLED, data: { places: [WINDOWS_DRIVE, DATA_DRIVE], suggested: 'D:' } };
/** The laboratory found on D:, which the shell picks. */
const FOUND_ON_D: InstallInfo = { ...NOT_INSTALLED, data: { places: [WINDOWS_DRIVE, { ...DATA_DRIVE, found: FOUND }], suggested: 'D:' } };

/** A stand-in for the settings window's bridge, recording what the page asks it. */
function fakeBridge(overrides: Partial<SetupBridge> = {}, settings: DesktopSettings = SETTINGS, install: InstallInfo = NOT_INSTALLED) {
  const calls: { name: string; args: unknown[] }[] = [];
  const record =
    <T>(name: string, answer: T) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      return Promise.resolve(answer);
    };
  const bridge: SetupBridge = {
    getSettings: record('getSettings', settings),
    saveSettings: record('saveSettings', { ...settings, saveProblems: [], deployment: 'unchanged' as const }),
    status: record('status', STATUS),
    onStatus: () => () => undefined,
    serverStatus: record('serverStatus', null),
    serverInstallInfo: record('serverInstallInfo', install),
    chooseMedia: record('chooseMedia', { ok: true as const, version: '1.4.0', signed: true, winsw: true, mongodb: '8.0.4' }),
    installServer: record('installServer', { ok: true as const, version: '1.4.0', settings: { ...settings, profile: 'standalone' as const }, recovery: SHEET }),
    continueServer: record('continueServer', { ok: true as const, version: '1.4.0', settings: { ...settings, profile: 'standalone' as const }, laboratory: FOUND, at: '2026-12-07T10:00:00.000Z' }),
    activate: record('activate', { ok: true as const }),
    installLog: record('installLog', ['checking the bundle']),
    connection: record('connection', { state: 'not-set-up', label: { ar: 'لم يُضبط بعد', en: 'Not set up' } }),
    onConnection: () => () => undefined,
    pair: record('pair', { ok: true, settings: { ...settings, profile: 'client' as const, host: { url: 'https://192.168.1.20:8443', paired: true } } }),
    openLogs: record('openLogs', ''),
    openLab: record('openLab', undefined),
    identify: record('identify', { ok: true as const, laboratory: { id: '6a3a23fb5248934a9c821ef8', code: 'alnoor', name: { ar: 'النور', en: 'Al-Noor' } }, setupKey: 'eyJ2', edition: 'offline-host' as const, expires: '2027-10-15' }),
    ...overrides,
  };
  return { bridge, calls };
}

/** The shared testing stub reads `lang` only; this page also sets and toggles it. */
function langStub() {
  const lang = signal<'ar' | 'en'>('ar');
  return {
    lang,
    rtl: computed(() => lang() === 'ar'),
    dir: computed(() => (lang() === 'ar' ? 'rtl' : 'ltr')),
    set: (value: 'ar' | 'en') => lang.set(value),
    toggle: () => lang.set(lang() === 'ar' ? 'en' : 'ar'),
  };
}

function configure(bridge: SetupBridge, extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: LangService, useValue: langStub() },
      { provide: SetupService, useValue: { bridge, present: true } },
      ...extra,
    ] as never[],
  });
}


async function settle(fixture: { detectChanges(): void }) {
  for (let i = 0; i < 3; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }
}

async function renderPage(bridge: SetupBridge) {
  configure(bridge);
  const fixture = TestBed.createComponent(SetupPage);
  fixture.detectChanges();
  await settle(fixture);
  return fixture;
}

const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';
type Page = {
  form: { patchValue(v: object): void; controls: { code: { value: string }; cloudUrl: { value: string } } };
  choose(choice: 'online' | 'client'): void;
  save(): Promise<void>;
  pair(): Promise<void>;
  toggleLanguage(): Promise<void>;
};

describe('Setting up this PC — the page', () => {
  it('a fresh install with no server opens on activation: the key alone, the two other answers beneath, no settings', async () => {
    const { bridge } = fakeBridge({}, FRESH);
    const fixture = await renderPage(bridge);
    const at = (selector: string) => fixture.nativeElement.querySelector(selector);
    expect(at('[data-install-panel]')).toBeTruthy();
    expect(at('[data-key]')).toBeTruthy();
    expect(at('[data-owner]')).toBeNull();
    expect(at('[data-welcome]')).toBeTruthy();
    expect(fixture.nativeElement.querySelectorAll('[data-choice]').length).toBe(2);
    expect(at('[data-settings]')).toBeNull();
    expect(at('[data-connector-state]')).toBeNull();
  });

  it('choosing another answer leads to the settings, with that answer chosen', async () => {
    const { bridge } = fakeBridge({}, FRESH);
    const fixture = await renderPage(bridge);
    (fixture.componentInstance as unknown as Page).choose('client');
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-install-panel]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-settings]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-client]')).toBeTruthy();
  });

  it('a fresh install where the server is already in (the app reinstalled): the settings, not the activation', async () => {
    const { bridge } = fakeBridge({}, FRESH, { ...NOT_INSTALLED, installed: true });
    const fixture = await renderPage(bridge);
    expect(fixture.nativeElement.querySelector('[data-install-panel]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-settings]')).toBeTruthy();
  });

  it('once the server is in: the result and the recovery sheet, alone', async () => {
    const { bridge } = fakeBridge({}, FRESH);
    configure(bridge, [{ provide: PrintService, useValue: { printElement: () => undefined } }]);
    const fixture = TestBed.createComponent(SetupPage);
    fixture.detectChanges();
    await settle(fixture);
    const state = fixture.debugElement.injector.get(SetupState);
    state.finished.set({ version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: { ok: true } });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-done]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-install-panel]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-welcome]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-settings]')).toBeNull();
  });

  it('a PC set up already: no first-run question; the summary from the shell', async () => {
    const { bridge } = fakeBridge();
    const fixture = await renderPage(bridge);
    expect(fixture.nativeElement.querySelector('[data-welcome]')).toBeNull();
    expect(text(fixture)).toContain('لم يُضبط بعد');
    expect(text(fixture)).toContain('lis.setup.states.not-configured');
    expect(fixture.nativeElement.querySelector('[data-state-detail]')).toBeTruthy();
  });

  it('saves what this PC is, the address and the language — through the shell, which asks first', async () => {
    const { bridge, calls } = fakeBridge();
    const fixture = await renderPage(bridge);
    const page = fixture.componentInstance as unknown as Page;
    page.form.patchValue({ cloudUrl: 'https://other-lab.example.com' });
    await page.save();
    expect(calls.find((c) => c.name === 'saveSettings')?.args).toEqual([{ profile: 'online', cloudUrl: 'https://other-lab.example.com', language: 'ar' }]);
  });

  it('a PC to work online starts on the platform’s address, and keeps one already saved', async () => {
    const fresh = await renderPage(fakeBridge({}, FRESH).bridge);
    expect((fresh.componentInstance as unknown as Page).form.controls.cloudUrl.value).toBe('https://lab.spacea.dev');

    const saved = await renderPage(fakeBridge().bridge);
    expect((saved.componentInstance as unknown as Page).form.controls.cloudUrl.value).toBe('https://lab.example.com');
  });

  it('says so when the person declined the change in the shell’s dialog', async () => {
    const { bridge } = fakeBridge({ saveSettings: () => Promise.resolve({ ...SETTINGS, saveProblems: [], deployment: 'cancelled' as const }) });
    const fixture = await renderPage(bridge);
    await (fixture.componentInstance as unknown as Page).save();
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.setup.deploymentCancelled');
  });

  it('pairs with the laboratory server by address and code, then forgets the code', async () => {
    const { bridge, calls } = fakeBridge();
    const fixture = await renderPage(bridge);
    const page = fixture.componentInstance as unknown as Page;
    page.form.patchValue({ profile: 'client', hostUrl: 'https://192.168.1.20:8443', code: 'ABCD-EFGH-JKLM' });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-client]')).toBeTruthy();
    await page.pair();
    expect(calls.find((c) => c.name === 'pair')?.args).toEqual(['https://192.168.1.20:8443', 'ABCD-EFGH-JKLM']);
    expect(page.form.controls.code.value).toBe('');
  });

  it('the language button saves the language FIRST and nothing else — the lab app then reloads to change it', async () => {
    const { bridge, calls } = fakeBridge();
    const fixture = await renderPage(bridge);
    // The real LangService.set reloads the page: whatever comes after it never runs.
    const lang = TestBed.inject(LangService) as unknown as { set(value: string): void; lang(): string };
    const realSet = lang.set;
    let savedBeforeSwitch = false;
    lang.set = (value: string) => {
      savedBeforeSwitch = calls.some((c) => c.name === 'saveSettings');
      realSet(value);
    };
    await (fixture.componentInstance as unknown as Page).toggleLanguage();
    expect(calls.find((c) => c.name === 'saveSettings')?.args).toEqual([{ language: 'en' }]);
    expect(savedBeforeSwitch).toBe(true);
    expect(lang.lang()).toBe('en');
  });
});

describe('Setting up this PC — installing the server', () => {
  async function renderPanel(bridge: SetupBridge) {
    configure(bridge, [SetupState]);
    await TestBed.inject(SetupState).load();
    const fixture = TestBed.createComponent(InstallPanel);
    fixture.detectChanges();
    await settle(fixture);
    return fixture;
  }
  type Panel = { form: { patchValue(v: object): void; controls: Record<string, { value: unknown; errors: unknown }> }; install(): Promise<void>; chooseMedia(): Promise<void>; continueFound(): Promise<void> };
  /** Past the pause after which a typed key is looked up. */
  const afterTyping = async (fixture: { detectChanges(): void }) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await settle(fixture);
  };

  it('looks the key up as it is typed — once, after a pause — names the laboratory, serves the network for a host licence, and only then asks for the owner', async () => {
    const { bridge, calls } = fakeBridge();
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    expect(fixture.nativeElement.querySelector('[data-owner]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-install]')).toBeNull();
    panel.form.patchValue({ setupKey: 'SLK-7KQ2M' });
    panel.form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    expect(calls.filter((c) => c.name === 'identify').map((c) => c.args[0])).toEqual([ACTIVATION_KEY]);
    expect(text(fixture)).toContain('lis.setup.install.setupKeyLab');
    expect(text(fixture)).toContain('lis.setup.install.editions.offline-host');
    expect(panel.form.controls['lan'].value).toBe(true);
    expect(fixture.nativeElement.querySelector('[data-owner]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.setup.install.activate');
    // The licence decides the network, not a checkbox.
    expect(fixture.nativeElement.querySelector('[data-lan]')).toBeNull();
  });

  it('says why a key names no laboratory — and asks for nothing more', async () => {
    const { bridge } = fakeBridge({ identify: () => Promise.resolve({ ok: false as const, reason: 'used' }) });
    const fixture = await renderPanel(bridge);
    (fixture.componentInstance as unknown as Panel).form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    expect(text(fixture)).toContain('lis.setup.install.keyFailed.used');
    expect(fixture.nativeElement.querySelector('[data-owner]')).toBeNull();
  });

  it('the server the app carries: no media, no MongoDB to choose', async () => {
    const fixture = await renderPanel(fakeBridge({}, SETTINGS, { ...NOT_INSTALLED, media: { version: '1.4.0', folder: 'x', winsw: true, mongodb: '8.0.4', bundled: true } }).bridge);
    (fixture.componentInstance as unknown as Panel).form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    expect(fixture.nativeElement.querySelector('[data-owner]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-choose-media]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-mongod]')).toBeNull();
  });

  it('installed: hands the page the result — the activation key, how activation went, the recovery sheet', async () => {
    const outcome = { ok: false as const, step: 'activate' as const, reason: 'unreachable' };
    const { bridge } = fakeBridge({ installServer: () => Promise.resolve({ ok: true as const, version: '1.4.0', settings: SETTINGS, activation: outcome, recovery: SHEET }) });
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    panel.form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    await panel.install();
    expect(TestBed.inject(SetupState).finished()).toEqual({ version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: outcome });
  });

  it('a setup key is installed for a licence by hand — serving the network if asked — and no activation key is kept', async () => {
    const { bridge, calls } = fakeBridge({ identify: () => Promise.resolve({ ok: true as const, laboratory: SHEET.laboratory, setupKey: 'eyJ2', offline: true as const }) });
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    panel.form.patchValue({ setupKey: 'eyJ2' });
    await afterTyping(fixture);
    expect(text(fixture)).toContain('lis.setup.install.install');
    expect(fixture.nativeElement.querySelector('[data-lan]')).toBeTruthy();
    panel.form.patchValue({ lan: true });
    await panel.install();
    expect((calls.find((c) => c.name === 'installServer')?.args[0] as { lan: boolean }).lan).toBe(true);
    expect(TestBed.inject(SetupState).finished()?.key).toBeNull();
  });

  it('a key the platform refused at install: on the key field, in words', async () => {
    const { bridge } = fakeBridge({ installServer: () => Promise.resolve({ ok: false as const, reason: 'key', keyReason: 'revoked' }) });
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    await panel.install();
    fixture.detectChanges();
    expect(panel.form.controls['setupKey'].errors).toEqual({ server: 'lis.setup.install.keyFailed.revoked' });
  });

  it('an UPDATE installer says it cannot install a laboratory, and where the full one is', async () => {
    const media = { version: '1.1.12', folder: 'C:\app\server-media', winsw: true, mongodb: '8.0.34', bundled: true, light: true, fullDownload: 'https://portal.test/api/desktop/download/latest' };
    const { bridge } = fakeBridge({}, SETTINGS, { ...NOT_INSTALLED, media });
    const fixture = await renderPanel(bridge);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-install-light]')).toBeTruthy();
    expect(el.querySelector('[data-full-download]')?.getAttribute('href')).toBe('https://portal.test/api/desktop/download/latest');
    expect(text(fixture)).toContain('lis.setup.install.lightMedia');
  });

  it('asks which MongoDB until the media carries one', async () => {
    const { bridge } = fakeBridge();
    const fixture = await renderPanel(bridge);
    (fixture.componentInstance as unknown as Panel).form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    expect(fixture.nativeElement.querySelector('[data-mongod]')).toBeTruthy();
    bridge.serverInstallInfo = () => Promise.resolve({ ...NOT_INSTALLED, media: { version: '1.4.0', folder: 'E:\\', winsw: true, mongodb: '8.0.4' } });
    await (fixture.componentInstance as unknown as Panel).chooseMedia();
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-mongod]')).toBeNull();
    expect(text(fixture)).toContain('lis.setup.install.mediaReady');
  });

  it('marks the fields the installer refused, and says why', async () => {
    const { bridge } = fakeBridge({
      installServer: () => Promise.resolve({ ok: false as const, reason: 'invalid', problems: { ownerPasswordAgain: 'mismatch', username: 'invalid' } }),
    });
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    panel.form.patchValue({ setupKey: ACTIVATION_KEY });
    await afterTyping(fixture);
    await panel.install();
    fixture.detectChanges();
    expect(panel.form.controls['ownerPasswordAgain'].errors).toEqual({ server: 'lis.setup.install.problems.ownerPasswordAgain' });
    expect(panel.form.controls['username'].errors).toEqual({ server: 'lis.setup.install.problems.username' });
    expect(text(fixture)).toContain('lis.setup.install.failed.invalid');
  });

  it('hands the installer the key and the owner’s account alone — the recovery secrets are made by the shell — and keeps no password after', async () => {
    const { bridge, calls } = fakeBridge();
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    panel.form.patchValue({ setupKey: 'k', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1' });
    await panel.install();
    const sent = calls.find((c) => c.name === 'installServer')?.args[0] as Record<string, unknown>;
    expect(sent).toEqual({ setupKey: 'k', username: 'owner', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1', mongod: 'C:\\MongoDB\\bin\\mongod.exe', lan: false });
    for (const name of ['ownerPassword', 'ownerPasswordAgain']) {
      expect(panel.form.controls[name].value, name).toBe('');
    }
  });

  it('offers this PC\'s drives with the shell\'s pick chosen, and sends the DRIVE with the installation — never a folder', async () => {
    const { bridge, calls } = fakeBridge({}, SETTINGS, TWO_DRIVES);
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-where]')).toBeTruthy();
    expect(el.querySelectorAll('[data-drive]').length).toBe(2);
    expect(panel.form.controls['drive'].value).toBe('D:');
    expect(el.querySelector('[data-where-hint]')?.textContent).toContain('lis.setup.install.where.otherHint');
    expect(text(fixture)).toContain('lis.setup.install.where.windows');
    panel.form.patchValue({ setupKey: 'k', ownerPassword: 'OwnerPass!1', ownerPasswordAgain: 'OwnerPass!1' });
    await panel.install();
    const sent = calls.find((c) => c.name === 'installServer')?.args[0] as Record<string, unknown>;
    expect(sent['drive']).toBe('D:');
    expect(Object.values(sent)).not.toContain(DATA_DRIVE.folder);
  });

  it('Windows\' own drive chosen while another exists: says the data would go with a reinstalled Windows', async () => {
    const fixture = await renderPanel(fakeBridge({}, SETTINGS, TWO_DRIVES).bridge);
    (fixture.componentInstance as unknown as Panel).form.patchValue({ drive: 'C:' });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-where-hint]')?.textContent).toContain('lis.setup.install.where.windowsHint');
  });

  it('a PC with Windows\' drive alone: says so, and asks for backups elsewhere', async () => {
    const fixture = await renderPanel(fakeBridge({}, SETTINGS, { ...NOT_INSTALLED, data: { places: [WINDOWS_DRIVE], suggested: 'C:' } }).bridge);
    expect(fixture.nativeElement.querySelector('[data-where-hint]')?.textContent).toContain('lis.setup.install.where.onlyWindows');
  });

  it('a drive holding a laboratory: CONTINUES with it — no key, no owner, no new sheet — and the page shows it continued', async () => {
    const { bridge, calls } = fakeBridge({}, SETTINGS, FOUND_ON_D);
    const fixture = await renderPanel(bridge);
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-found-on-drive]')).toBeTruthy();
    expect(el.querySelector('[data-continue-found]')?.textContent).toContain('lis.setup.install.continue.title');
    expect(el.querySelector('[data-key]')).toBeNull();
    expect(el.querySelector('[data-owner]')).toBeNull();
    expect(el.querySelector('[data-install]')).toBeNull();
    expect(el.querySelector('[data-continue]')).toBeTruthy();
    await (fixture.componentInstance as unknown as Panel).continueFound();
    expect(calls.find((c) => c.name === 'continueServer')?.args).toEqual([{ drive: 'D:', mongod: 'C:\\MongoDB\\bin\\mongod.exe' }]);
    expect(calls.some((c) => c.name === 'installServer')).toBe(false);
    const state = TestBed.inject(SetupState);
    expect(state.continued()).toEqual({ version: '1.4.0', laboratory: FOUND, at: '2026-12-07T10:00:00.000Z' });
    expect(state.finished()).toBeNull();
  });

  it('another drive than the one holding the laboratory: the usual installation, key and all', async () => {
    const fixture = await renderPanel(fakeBridge({}, SETTINGS, FOUND_ON_D).bridge);
    (fixture.componentInstance as unknown as Panel).form.patchValue({ drive: 'C:' });
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-continue-found]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-key]')).toBeTruthy();
  });

  it('a continuation refused because the data went: says so, and reads the drives again', async () => {
    const { bridge, calls } = fakeBridge({ continueServer: () => Promise.resolve({ ok: false as const, reason: 'no-data' }) }, SETTINGS, FOUND_ON_D);
    const fixture = await renderPanel(bridge);
    const before = calls.filter((c) => c.name === 'serverInstallInfo').length;
    await (fixture.componentInstance as unknown as Panel).continueFound();
    fixture.detectChanges();
    expect(text(fixture)).toContain('lis.setup.install.failed.no-data');
    expect(calls.filter((c) => c.name === 'serverInstallInfo').length).toBe(before + 1);
    expect(TestBed.inject(SetupState).continued()).toBeNull();
  });

  it('sizes as a drive is offered', () => {
    expect(diskSize(98 * 1024 ** 3)).toBe('98 GB');
    expect(diskSize(2.27 * 1024 ** 3)).toBe('2.3 GB');
    expect(diskSize(512 * 1024 ** 2)).toBe('512 MB');
    expect(diskSize(null)).toBe('');
  });
});

describe('Setting up this PC — a laboratory continued (D39)', () => {
  const CONTINUED: Continued = { version: '1.4.0', laboratory: FOUND, at: '2026-12-07T10:00:00.000Z' };
  const status = (at: string, state: string): ServerStatus => ({ state: 'running', at, license: { state } });
  async function renderContinued(serverStatus: ServerStatus | null, overrides: Partial<SetupBridge> = {}) {
    const { bridge, calls } = fakeBridge({ serverStatus: () => Promise.resolve(serverStatus), ...overrides }, { ...SETTINGS, profile: 'standalone' });
    configure(bridge, [SetupState]);
    const state = TestBed.inject(SetupState);
    await state.load();
    state.continued.set(CONTINUED);
    const fixture = TestBed.createComponent(SetupContinued);
    fixture.detectChanges();
    await settle(fixture);
    return { fixture, calls, state };
  }
  type View = { form: { patchValue(v: object): void; controls: Record<string, { value: string }> } };

  it('no recovery sheet to print, and the laboratory opens at once', async () => {
    const { fixture, calls } = await renderContinued(status('2026-12-07T10:00:20.000Z', 'valid'));
    expect(text(fixture)).toContain('lis.setup.continued.title');
    expect(fixture.nativeElement.querySelector('[data-recovery-sheet]')).toBeNull();
    (fixture.nativeElement.querySelector('[data-open-lab] button') as HTMLButtonElement).click();
    expect(calls.some((c) => c.name === 'openLab')).toBe(true);
  });

  it('a status from before the installation is the previous Windows\': the licence is still being read', async () => {
    const { fixture } = await renderContinued(status('2026-12-05T08:30:00.000Z', 'valid'));
    expect(fixture.nativeElement.querySelector('[data-licence-reading]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-licence-working]')).toBeNull();
  });

  it('valid on this PC (the server installed again on the same Windows): says so, and asks nothing', async () => {
    const { fixture } = await renderContinued(status('2026-12-07T10:00:20.000Z', 'valid'));
    expect(fixture.nativeElement.querySelector('[data-licence-working]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-continued-activate]')).toBeNull();
  });

  it('bound to the previous Windows: says what to do, and activates with the key the supplier reset — the form submits, the password is not kept', async () => {
    const { fixture, calls } = await renderContinued(status('2026-12-07T10:00:20.000Z', 'other-machine'));
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-licence-other]')?.textContent).toContain('lis.setup.continued.otherMachine');
    const view = fixture.componentInstance as unknown as View;
    view.form.patchValue({ key: ` ${ACTIVATION_KEY} `, username: 'Owner', password: 'OwnerPass!1' });
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    el.querySelector('[data-continued-activate]')!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    await settle(fixture);
    expect(calls.find((c) => c.name === 'activate')?.args).toEqual([{ key: ACTIVATION_KEY, code: 'alnoor', username: 'owner', password: 'OwnerPass!1' }]);
    expect(view.form.controls['password'].value).toBe('');
    expect(el.querySelector('[data-activation-outcome]')?.textContent).toContain('lis.setup.continued.activated');
  });

  it('activation refused (the key not reset yet): in words', async () => {
    const { fixture } = await renderContinued(status('2026-12-07T10:00:20.000Z', 'other-machine'), {
      activate: () => Promise.resolve({ ok: false as const, step: 'activate' as const, reason: 'used' }),
    });
    const view = fixture.componentInstance as unknown as View;
    view.form.patchValue({ key: ACTIVATION_KEY, password: 'x' });
    fixture.nativeElement.querySelector('[data-continued-activate]')!.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-activation-outcome]')?.textContent).toContain('lis.setup.install.activationReasons.used');
  });

  it('the page shows it alone once continued', async () => {
    const { bridge } = fakeBridge({}, FRESH, FOUND_ON_D);
    configure(bridge);
    const fixture = TestBed.createComponent(SetupPage);
    fixture.detectChanges();
    await settle(fixture);
    fixture.debugElement.injector.get(SetupState).continued.set(CONTINUED);
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-continued]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-install-panel]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-welcome]')).toBeNull();
  });
});

describe('Setting up this PC — done', () => {
  async function renderDone(finished: Finished, overrides: Partial<SetupBridge> = {}) {
    const { bridge, calls } = fakeBridge(overrides);
    const printed: { el: HTMLElement; title?: string }[] = [];
    configure(bridge, [SetupState, { provide: PrintService, useValue: { printElement: (el: HTMLElement, opts?: { title?: string }) => printed.push({ el, title: opts?.title }) } }]);
    TestBed.inject(SetupState).finished.set(finished);
    const fixture = TestBed.createComponent(SetupDone);
    fixture.detectChanges();
    await settle(fixture);
    return { fixture, calls, printed };
  }
  type Done = {
    password: { setValue(v: string): void; value: string };
    kept: { setValue(v: boolean): void };
    activationWhy(): string;
    activate(): Promise<void>;
    printSheet(): void;
    openLab(): void;
  };
  const openButton = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.querySelector('[data-open-lab] button') as HTMLButtonElement | null;

  it('activated: says so, and shows the recovery sheet — the backup administrator and the passphrase', async () => {
    const { fixture } = await renderDone({ version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: { ok: true } });
    expect(fixture.nativeElement.querySelector('[data-activated]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-retry]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-backup-password]')?.textContent).toContain(SHEET.backupPassword);
    expect(fixture.nativeElement.querySelector('[data-passphrase]')?.textContent).toContain(SHEET.passphrase);
    expect(text(fixture)).toContain('النور');
  });

  it('the laboratory opens only once the sheet is printed — printing the sheet block alone — or kept', async () => {
    const { fixture, calls, printed } = await renderDone({ version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: { ok: true } });
    const done = fixture.componentInstance as unknown as Done;
    expect(openButton(fixture)?.disabled).toBe(true);
    done.openLab();
    expect(calls.some((c) => c.name === 'openLab')).toBe(false);

    done.printSheet();
    await settle(fixture);
    expect(printed.length).toBe(1);
    expect(printed[0].el.hasAttribute('data-recovery-sheet')).toBe(true);
    expect(openButton(fixture)?.disabled).toBe(false);
    done.openLab();
    expect(calls.some((c) => c.name === 'openLab')).toBe(true);
  });

  it('not activated (no internet then): why, and activation again with the owner’s password — which is not kept', async () => {
    const { fixture, calls } = await renderDone({ version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: { ok: false, step: 'activate', reason: 'unreachable' } });
    expect(fixture.nativeElement.querySelector('[data-not-activated]')).toBeTruthy();
    const done = fixture.componentInstance as unknown as Done;
    // The test loader echoes keys without their values: the reason is read where it is worded.
    expect(done.activationWhy()).toBe('lis.setup.install.activationReasons.unreachable');
    done.password.setValue('OwnerPass!1');
    // The form itself, as the button submits it. A submit nobody prevents is the browser's:
    // the window reloaded and this sheet — shown once — was gone.
    const submit = new Event('submit', { bubbles: true, cancelable: true });
    fixture.nativeElement.querySelector('[data-retry]')!.dispatchEvent(submit);
    expect(submit.defaultPrevented).toBe(true);
    await settle(fixture);
    expect(calls.find((c) => c.name === 'activate')?.args).toEqual([{ key: ACTIVATION_KEY, code: 'alnoor', username: 'owner', password: 'OwnerPass!1' }]);
    expect(done.password.value).toBe('');
    expect(fixture.nativeElement.querySelector('[data-activated]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-retry]')).toBeNull();
  });

  it('a wrong password on the second try says so', async () => {
    const { fixture } = await renderDone(
      { version: '1.4.0', recovery: SHEET, key: ACTIVATION_KEY, activation: { ok: false, step: 'activate', reason: 'unreachable' } },
      { activate: () => Promise.resolve({ ok: false as const, step: 'sign-in' as const, reason: 'http-401' }) },
    );
    const done = fixture.componentInstance as unknown as Done;
    await done.activate();
    await settle(fixture);
    expect(fixture.nativeElement.querySelector('[data-not-activated]')).toBeTruthy();
    expect(done.activationWhy()).toBe('lis.setup.install.activationReasons.sign-in');
  });

  it('a setup key: the licence by hand, and nothing to activate here', async () => {
    const { fixture } = await renderDone({ version: '1.4.0', recovery: SHEET, key: null, activation: null });
    expect(fixture.nativeElement.querySelector('[data-licence-by-hand]')).toBeTruthy();
    expect(fixture.nativeElement.querySelector('[data-retry]')).toBeNull();
    expect(fixture.nativeElement.querySelector('[data-recovery-sheet]')).toBeTruthy();
  });
});

describe('only in the settings window', () => {
  it('knows the settings bridge only when it is one', () => {
    expect(setupBridge(undefined)).toBeNull();
    expect(setupBridge({})).toBeNull();
    expect(setupBridge({ desktop: { getSettings: () => Promise.resolve(SETTINGS) } as unknown as SetupBridge })).toBeNull();
    const { bridge } = fakeBridge();
    expect(setupBridge({ desktop: bridge })).toBe(bridge);
  });

  it('the route does not match anywhere else', () => {
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({ providers: [{ provide: SetupService, useValue: { bridge: null, present: false } }] });
    expect(TestBed.runInInjectionContext(() => setupGuard({} as Route, []))).toBe(false);
    const setup = routes.find((route) => route.path === 'setup');
    expect(setup?.canMatch).toContain(setupGuard);
  });
});

describe('Setting up this PC — its words', () => {
  const sources = {
    ...((import.meta as any).glob('./*.html', { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
    ...((import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  };
  const literal = new Set<string>();
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(/['`](lis\.setup\.[A-Za-z0-9.-]+[A-Za-z0-9])['`]/g)) literal.add(match[1]);
  }
  const family = (prefix: string, names: string[]) => names.map((name) => `lis.setup.${prefix}.${name}`);
  const built = [
    ...family('states', ['online', 'offline', 'unauthorized', 'unpaid', 'not-configured', 'starting', 'stopped']),
    ...family('welcome', ['online', 'onlineHint', 'client', 'clientHint']),
    ...family('serverStates', ['running', 'degraded', 'starting', 'stopping']),
    ...family('fields', ['profile', 'cloudUrl', 'hostUrl', 'serverUrl']),
    ...family('profiles', ['online', 'standalone', 'host', 'client']),
    ...family('profileHints', ['online', 'standalone', 'host', 'client']),
    ...family('pairFailed', ['wrong-code', 'no-code', 'host-not-proved', 'device-limit', 'too-many-attempts', 'https-required', 'cancelled', 'unreachable']),
    ...family('recovery', ['backup', 'reset']),
    ...family('problems', ['required', 'invalid-url', 'unsupported-scheme', 'https-required', 'credentials-in-url', 'profile-unavailable', 'unknown-profile', 'invalid']),
    ...family('install', ['mediaReady', 'mediaUnsigned', 'mediaMongo', 'mediaNoWinsw']),
    ...family('install.mediaFailed', ['no-bundle', 'refused']),
    ...family('install.failed', ['installed', 'no-media', 'no-winsw', 'invalid', 'cancelled', 'refused', 'failed', 'light-media', 'drive', 'data-found', 'no-data']),
    ...family('install.problems', ['setupKey', 'username', 'ownerPassword', 'ownerPasswordAgain', 'mongod', 'other']),
    ...family('install.editions', ['offline-standalone', 'offline-host']),
    ...family('install.keyFailed', ['unknown', 'revoked', 'used', 'moved', 'unreachable', 'invalid']),
    ...family('install.activationReasons', ['unreachable', 'used', 'revoked', 'unknown', 'not-answering', 'sign-in', 'other']),
    'lis.setup.install.activate',
    'lis.setup.install.install',
  ];
  const at = (bundle: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('reads its sources (or this check checks nothing)', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(5);
    expect(literal.size).toBeGreaterThan(30);
  });

  it('finds every key it names in both bundles', () => {
    const missing: string[] = [];
    for (const key of [...literal, ...built]) {
      for (const [lang, bundle] of [['en', enBundle], ['ar', arBundle]] as const) {
        const value = at(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
