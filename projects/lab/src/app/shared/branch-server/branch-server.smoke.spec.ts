import { computed, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { LangService } from '@space/core-translate';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { BranchServerView } from '../../core/copy/branch-server';
import { branchBannerLine } from '../../core/copy/branch-server-banner';
import { BranchBridge, BranchOnPc, DesktopSettings, SetupBridge, SetupService, canBranch } from '../../core/desktop/desktop';
import { PrintService } from '../../core/print/print.service';
import { InstallPanel } from '../../modules/setup/install-panel';
import { SetupPage } from '../../modules/setup/setup-page';
import { SetupState } from '../../modules/setup/setup.state';
import { BranchServerPanel, branchStep } from './branch-server-panel';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** A branch server syncing as it should. */
const SYNCING: BranchServerView = {
  enabled: true,
  phase: 'syncing',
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
/** Just installed: no licence, not linked, no branch, nothing taken. */
const NEW: BranchServerView = {
  ...SYNCING,
  phase: 'new',
  writable: false,
  branch: null,
  link: { through: true, linked: false, at: null },
  licence: { state: 'missing', linkUntil: null, expiresAt: null, maySync: false },
  firstSyncedAt: null,
  syncedAt: null,
  pending: 0,
  main: { reachable: false, lastContactAt: null, unreachableSince: null },
};
const LICENSED: BranchServerView = { ...NEW, licence: SYNCING.licence };
const LINKED: BranchServerView = { ...LICENSED, link: SYNCING.link };
const TAKING: BranchServerView = { ...LINKED, phase: 'snapshot', branch: SYNCING.branch, snapshot: { collection: 'visits', done: 12, total: 48, rows: 9000, again: false } };

const LAB = { id: '6a3a23fb5248934a9c821ef8', code: 'alnour', name: 'النور' };

/** The shell's branch calls, answering `view` and recording what is asked. */
function branchBridge(views: BranchServerView[] | BranchServerView | null, overrides: Partial<BranchBridge> = {}) {
  const calls: { name: string; args: unknown[] }[] = [];
  const list = Array.isArray(views) ? [...views] : [views];
  let current = list.shift() ?? null;
  const record =
    <T>(name: string, answer: T, next = false) =>
    (...args: unknown[]) => {
      calls.push({ name, args });
      if (next && list.length) current = list.shift() ?? null;
      return Promise.resolve(answer);
    };
  const bridge: BranchBridge = {
    branchStatus: () => Promise.resolve<BranchOnPc>({ installed: true, laboratory: LAB, view: current }),
    activateBranch: record('activateBranch', { ok: true as const, branch: LICENSED }, true),
    linkBranch: record('linkBranch', { ok: true as const, status: 200, body: LINKED }, true),
    mainBranches: record('mainBranches', {
      ok: true as const,
      status: 200,
      body: [
        { _id: '6a3a23fb5248934a9c821ef9', code: 'MAADI', name: { ar: 'المعادي', en: 'Maadi' } },
        { _id: '6a3a23fb5248934a9c821efa', code: 'NASR', name: { ar: 'مدينة نصر', en: 'Nasr City' } },
      ],
    }),
    registerBranch: record('registerBranch', { ok: true as const, status: 201, body: {} }, true),
    syncBranch: record('syncBranch', { ok: true as const, status: 200, body: SYNCING }),
    ...overrides,
  };
  return { bridge, calls };
}

function langStub() {
  const lang = signal<'ar' | 'en'>('ar');
  return { lang, rtl: computed(() => lang() === 'ar'), dir: computed(() => (lang() === 'ar' ? 'rtl' : 'ltr')), set: (value: 'ar' | 'en') => lang.set(value), toggle: () => undefined };
}

function configure(extra: unknown[] = []) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: LangService, useValue: langStub() },
      ...extra,
    ] as never[],
  });
}

async function settle(fixture: { detectChanges(): void }) {
  for (let i = 0; i < 4; i++) {
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }
}

async function renderPanel(bridge: BranchBridge, key = '') {
  configure();
  const fixture = TestBed.createComponent(BranchServerPanel);
  fixture.componentRef.setInput('bridge', bridge);
  if (key) fixture.componentRef.setInput('key', key);
  fixture.detectChanges();
  await settle(fixture);
  return fixture;
}

const at = (fixture: { nativeElement: HTMLElement }, selector: string) => fixture.nativeElement.querySelector(selector) as HTMLElement | null;
const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';
type Panel = {
  keyForm: { controls: { key: { value: string; setValue(v: string): void } } };
  linkForm: { controls: { code: { setValue(v: string): void } } };
  accountForm: { controls: { username: { setValue(v: string): void }; password: { value: string; setValue(v: string): void } } };
  branchForm: { controls: { branch: { value: string; setValue(v: string): void } } };
  activate(): Promise<void>;
  link(): Promise<void>;
  signIn(): Promise<void>;
  register(): Promise<void>;
  syncNow(): Promise<void>;
};

describe('A branch server’s steps (D40)', () => {
  it('the first step it still needs, from its own account', () => {
    expect(branchStep(NEW)).toBe('licence');
    expect(branchStep(LICENSED)).toBe('link');
    expect(branchStep({ ...LICENSED, link: { through: false, linked: false, at: null } })).toBe('register');
    expect(branchStep({ ...SYNCING, error: { reason: 'not-linked', message: '', at: '' } })).toBe('link');
    expect(branchStep(LINKED)).toBe('register');
    expect(branchStep(TAKING)).toBe('sync');
    expect(branchStep(SYNCING)).toBe('working');
    expect(branchStep({ ...SYNCING, licence: { ...SYNCING.licence, state: 'expired' } })).toBe('licence');
  });

  it('a shell carries them only with every call', () => {
    expect(canBranch(branchBridge(SYNCING).bridge)).toBe(true);
    expect(canBranch({ branchStatus: () => Promise.resolve({ installed: false, laboratory: null, view: null }) })).toBe(false);
    expect(canBranch(null)).toBe(false);
  });
});

describe('A branch server’s panel (D40)', () => {
  it('just installed: the licence step, with the key it was installed with typed — the platform’s licence through the shell', async () => {
    const { bridge, calls } = branchBridge([NEW, LICENSED]);
    const fixture = await renderPanel(bridge, 'SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81');
    expect(at(fixture, '[data-branch-panel]')?.getAttribute('data-step')).toBe('licence');
    expect(at(fixture, '[data-branch-step="licence"]')?.getAttribute('data-state')).toBe('current');
    expect(at(fixture, '[data-branch-activate]')).toBeTruthy();
    const panel = fixture.componentInstance as unknown as Panel;
    expect(panel.keyForm.controls.key.value).toBe('SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81');
    await panel.activate();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'activateBranch')?.args).toEqual(['SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81']);
    expect(at(fixture, '[data-branch-panel]')?.getAttribute('data-step')).toBe('link');
    expect(at(fixture, '[data-branch-step="licence"]')?.getAttribute('data-state')).toBe('done');
  });

  it('licensed: the code from the main’s Space Link, then the main’s account lists its branches and the one chosen is registered — the password not kept', async () => {
    const { bridge, calls } = branchBridge([LICENSED, LINKED, TAKING]);
    const fixture = await renderPanel(bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    expect(at(fixture, '[data-branch-link]')).toBeTruthy();
    panel.linkForm.controls.code.setValue('ABCD-EFGH-JKLM');
    await panel.link();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'linkBranch')?.args).toEqual(['ABCD-EFGH-JKLM']);
    expect(at(fixture, '[data-branch-sign-in]')).toBeTruthy();

    panel.accountForm.controls.username.setValue('owner');
    panel.accountForm.controls.password.setValue('secret-1');
    await panel.signIn();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'mainBranches')?.args).toEqual([{ username: 'owner', password: 'secret-1' }]);
    expect(fixture.nativeElement.querySelectorAll('[data-branch-option]').length).toBe(2);
    expect(text(fixture)).toContain('المعادي');

    panel.branchForm.controls.branch.setValue('6a3a23fb5248934a9c821ef9');
    await panel.register();
    await settle(fixture);
    expect(calls.find((c) => c.name === 'registerBranch')?.args).toEqual([{ username: 'owner', password: 'secret-1', branch: '6a3a23fb5248934a9c821ef9' }]);
    expect(panel.accountForm.controls.password.value).toBe('');
    expect(at(fixture, '[data-branch-panel]')?.getAttribute('data-step')).toBe('sync');
    expect(at(fixture, '[data-branch-taking]')).toBeTruthy();
    expect(text(fixture)).toContain('lis.branchServer.panel.taking');
  });

  it('a refusal is said in words — a known one by name, any other with its message', async () => {
    const refused = branchBridge(LICENSED, { linkBranch: () => Promise.resolve({ ok: false as const, status: 422, reason: 'link-code' }) });
    const fixture = await renderPanel(refused.bridge);
    const panel = fixture.componentInstance as unknown as Panel;
    panel.linkForm.controls.code.setValue('WRONG');
    await panel.link();
    await settle(fixture);
    expect(at(fixture, '[data-branch-message]')?.textContent).toContain('lis.branchServer.reasons.link-code');

    const odd = branchBridge(SYNCING, { syncBranch: () => Promise.resolve({ ok: false as const, status: 500, reason: 'http-500', message: 'boom' }) });
    const other = await renderPanel(odd.bridge);
    await (other.componentInstance as unknown as Panel).syncNow();
    await settle(other);
    expect(at(other, '[data-branch-message]')?.textContent).toContain('lis.branchServer.reasons.other');
  });

  it('holding the laboratory: how it syncs, and a round now through the shell', async () => {
    const { bridge, calls } = branchBridge(SYNCING);
    const fixture = await renderPanel(bridge);
    expect(at(fixture, '[data-branch-steps]')).toBeNull();
    expect(at(fixture, '[data-branch-state]')?.getAttribute('data-phase')).toBe('syncing');
    expect(at(fixture, '[data-branch-pending]')?.textContent).toContain('3');
    await (fixture.componentInstance as unknown as Panel).syncNow();
    expect(calls.some((c) => c.name === 'syncBranch')).toBe(true);
  });

  it('a server that does not answer, or none on this PC, says so', async () => {
    const silent = await renderPanel(branchBridge(null).bridge);
    expect(at(silent, '[data-branch-not-answering]')).toBeTruthy();
    const none = await renderPanel({ ...branchBridge(null).bridge, branchStatus: () => Promise.resolve({ installed: false, laboratory: null, view: null }) });
    expect(at(none, '[data-branch-none]')).toBeTruthy();
  });
});

describe('The branch banner (D40)', () => {
  it('silent while it syncs; otherwise the one thing to know, most serious first', () => {
    expect(branchBannerLine(SYNCING)).toBeNull();
    expect(branchBannerLine(null)).toBeNull();
    expect(branchBannerLine({ ...SYNCING, phase: 'removed', removed: { reason: 'replaced', at: '2026-12-12' } })?.detail).toBe('lis.branchServer.banner.replacedHint');
    expect(branchBannerLine({ ...SYNCING, onItsOwn: true })?.title).toBe('lis.branchServer.banner.onItsOwn');
    expect(branchBannerLine({ ...SYNCING, licence: { ...SYNCING.licence, state: 'expired' } })?.params).toEqual({ state: 'expired' });
    expect(branchBannerLine({ ...SYNCING, error: { reason: 'not-linked', message: '', at: '' } })?.title).toBe('lis.branchServer.banner.notLinked');
    const cut = branchBannerLine({ ...SYNCING, main: { reachable: false, lastContactAt: null, unreachableSince: '2026-12-12T07:00:00Z' } });
    expect(cut?.title).toBe('lis.branchServer.banner.unreachable');
    expect(cut?.params).toMatchObject({ count: 3 });
    expect(branchBannerLine({ ...SYNCING, phase: 'snapshot', snapshot: { collection: null, done: 1, total: 4, rows: 0, again: true } })?.title).toBe('lis.branchServer.banner.again');
  });
});

describe('Setting up a branch server (D40)', () => {
  const SETTINGS: DesktopSettings = {
    profile: null,
    cloudUrl: '',
    host: { url: '', paired: false },
    serverUrl: '',
    hasKey: false,
    keyHint: '',
    language: 'ar',
    openAtLogin: false,
    startHidden: false,
    problems: [],
    recovery: null,
    suggestedServer: '',
  };
  const RECOVERY = { laboratory: { id: LAB.id, code: 'alnour', name: { ar: 'النور', en: 'Al-Noor' } }, passphrase: 'A1B2-C3D4-E5F6' };

  function setupBridge(views: BranchServerView[] | BranchServerView | null, installed = false) {
    const branch = branchBridge(views);
    const calls = branch.calls;
    const record =
      <T>(name: string, answer: T) =>
      (...args: unknown[]) => {
        calls.push({ name, args });
        return Promise.resolve(answer);
      };
    const bridge: SetupBridge = {
      ...branch.bridge,
      branchStatus: installed ? branch.bridge.branchStatus : () => Promise.resolve({ installed: false, laboratory: null, view: null }),
      getSettings: record('getSettings', SETTINGS),
      saveSettings: record('saveSettings', { ...SETTINGS, saveProblems: [], deployment: 'unchanged' as const }),
      status: record('status', null),
      onStatus: () => () => undefined,
      serverStatus: record('serverStatus', null),
      serverInstallInfo: record('serverInstallInfo', { installed, media: { version: '1.1.30', folder: 'x', winsw: true, mongodb: '8.0.4', bundled: true }, mongods: [] }),
      chooseMedia: record('chooseMedia', { ok: false as const, reason: 'cancelled' }),
      installServer: record('installServer', {
        ok: true as const,
        version: '1.1.30',
        settings: { ...SETTINGS, profile: 'host' as const },
        branch: true as const,
        activation: { ok: true as const, branch: LICENSED },
        recovery: RECOVERY,
      }),
      activate: record('activate', { ok: true as const }),
      identify: record('identify', { ok: true as const, laboratory: { id: LAB.id, code: 'alnour', name: { ar: 'النور', en: 'Al-Noor' } }, setupKey: 'eyJ2', edition: 'offline-branch' as const }),
      installLog: record('installLog', []),
      connection: record('connection', null),
      onConnection: () => () => undefined,
      pair: record('pair', { ok: true }),
      openLogs: record('openLogs', undefined),
      openLab: record('openLab', undefined),
    };
    return { bridge, calls };
  }

  it('a branch key asks for no owner: says what a branch server is, and installs it — then its sheet and steps, alone', async () => {
    const { bridge, calls } = setupBridge(LICENSED, false);
    configure([{ provide: SetupService, useValue: { bridge, present: true } }, { provide: PrintService, useValue: { printElement: () => undefined } }]);
    const fixture = TestBed.createComponent(SetupPage);
    fixture.detectChanges();
    await settle(fixture);
    const install = fixture.debugElement.query((el) => el.componentInstance instanceof InstallPanel)?.componentInstance as {
      form: { controls: { setupKey: { setValue(v: string): void } } };
      install(): Promise<void>;
    };
    install.form.controls.setupKey.setValue('SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81');
    await new Promise((resolve) => setTimeout(resolve, 700));
    await settle(fixture);
    expect(at(fixture, '[data-branch-install]')).toBeTruthy();
    expect(at(fixture, '[data-owner]')).toBeNull();
    expect(at(fixture, '[data-install]')?.textContent).toContain('lis.setup.install.branch.button');

    await install.install();
    await settle(fixture);
    expect(calls.some((c) => c.name === 'installServer')).toBe(true);
    expect(at(fixture, '[data-setup-branch]')).toBeTruthy();
    expect(at(fixture, '[data-install-panel]')).toBeNull();
    expect(at(fixture, '[data-passphrase]')?.textContent).toContain('A1B2-C3D4-E5F6');
    expect(at(fixture, '[data-branch-panel]')).toBeTruthy();
  });

  it('the laboratory opens only once the server holds it — and the sheet was kept', async () => {
    const { bridge, calls } = setupBridge([TAKING], true);
    configure([{ provide: SetupService, useValue: { bridge, present: true } }, { provide: PrintService, useValue: { printElement: () => undefined } }]);
    const fixture = TestBed.createComponent(SetupPage);
    fixture.detectChanges();
    await settle(fixture);
    const state = fixture.debugElement.injector.get(SetupState);
    state.branchFinished.set({ version: '1.1.30', recovery: RECOVERY, key: 'SLK-7KQ2M-X9D4F-B3HTV-0RWYN-5CJ81', activation: { ok: true, branch: LICENSED } });
    await settle(fixture);
    const open = () => at(fixture, '[data-open-lab] button') as HTMLButtonElement | null;
    expect(open()?.disabled).toBe(true);
    expect(calls.some((c) => c.name === 'openLab')).toBe(false);
  });

  it('a branch server that does not hold the laboratory yet opens the window on its steps, without a sheet', async () => {
    const { bridge } = setupBridge(LINKED, true);
    configure([{ provide: SetupService, useValue: { bridge, present: true } }, { provide: PrintService, useValue: { printElement: () => undefined } }]);
    // A server PC: the shell's profile says so.
    bridge.getSettings = () => Promise.resolve({ ...SETTINGS, profile: 'host' as const });
    const fixture = TestBed.createComponent(SetupPage);
    fixture.detectChanges();
    await settle(fixture);
    expect(at(fixture, '[data-setup-branch]')).toBeTruthy();
    expect(at(fixture, '[data-recovery-sheet]')).toBeNull();
    expect(at(fixture, '[data-settings]')).toBeNull();
  });
});

describe('A branch server’s words (D40)', () => {
  const sources = {
    ...((import.meta as any).glob(['./*.html', '../../modules/setup/setup-branch.ts', '../../modules/setup/install-panel.html', '../../core/copy/branch-server-banner.ts', '../../modules/working-offline/working-offline-page.ts'], {
      query: '?raw',
      import: 'default',
      eager: true,
    }) as Record<string, string>),
    ...((import.meta as any).glob(['./*.ts', '!./*.spec.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>),
  };
  const literal = new Set<string>();
  for (const source of Object.values(sources)) {
    for (const match of source.matchAll(/['`](lis\.(?:branchServer|setup\.branch|setup\.install\.branch)\.[A-Za-z0-9.-]+[A-Za-z0-9])['`]/g)) literal.add(match[1]);
  }
  const family = (prefix: string, names: string[]) => names.map((name) => `lis.branchServer.${prefix}.${name}`);
  const built = [
    ...family('panel.steps', ['licence', 'licenceHint', 'link', 'linkHint', 'register', 'registerHint', 'sync', 'syncHint']),
    ...family('phases', ['new', 'snapshot', 'syncing', 'removed']),
    ...family('reasons', ['link-code', 'device-limit', 'too-many-attempts', 'unreachable', 'not-linked', 'sign-in', 'licence', 'branches', 'branch', 'branch-required', 'other-laboratory', 'refused', 'not-branch', 'removed', 'used', 'revoked', 'unknown', 'not-answering', 'not-a-branch', 'other-installation', 'other-machine', 'missing', 'expired', 'other']),
    // The Branch servers page's words where it differs from Working without internet (`k()`).
    ...family('page', ['title', 'intro']),
    ...family('conflicts', ['title', 'hint', 'deletedThere', 'goneOnline', 'online', 'keepOnline', 'takeBranch', 'own', 'ownHint']),
    ...family('copies', ['title', 'hint', 'none']),
    'lis.setup.install.editions.offline-branch',
    'lis.thisPc.tabs.branch',
    'lis.thisPc.link.off.branch',
  ];
  const valueAt = (bundle: unknown, key: string) =>
    key.split('.').reduce<unknown>((value, part) => (value && typeof value === 'object' ? (value as Record<string, unknown>)[part] : undefined), bundle);

  it('reads its sources (or this check checks nothing)', () => {
    expect(Object.keys(sources).length).toBeGreaterThanOrEqual(5);
    expect(literal.size).toBeGreaterThan(30);
  });

  it('finds every key it names in both bundles', () => {
    const missing: string[] = [];
    for (const key of [...literal, ...built]) {
      for (const [lang, bundle] of [['en', enBundle], ['ar', arBundle]] as const) {
        const value = valueAt(bundle, key);
        if (typeof value !== 'string' || !value.trim()) missing.push(`${lang}: ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });
});
