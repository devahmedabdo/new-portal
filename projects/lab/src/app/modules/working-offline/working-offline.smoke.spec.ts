import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { CurrentBranchService } from '../../core/branch/current-branch.service';
import { BranchCopiesApi, BranchCopyRow, CopyConflict, CopyView, differingFields } from '../../core/copy/branch-copy';
import { CopyBanner } from '../../core/copy/copy-banner';
import { CopyStatusOnPc, DesktopService } from '../../core/desktop/desktop';
import { PERM } from '../../core/permissions/perm-keys';
import { FeaturesService, InitResponse } from '../../core/system/features.service';
import { CopyBranchPcs } from './copy-branch-pcs';
import { CopyThisPc } from './copy-this-pc';
import { WorkingOfflinePage } from './working-offline-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const LAB = '6b105cf65ade3de3bc84399c';

const VIEW: CopyView = {
  enabled: true,
  phase: 'following',
  writable: false,
  laboratory: { id: LAB, code: 'alandalus' },
  copyName: 'فرع المعادي',
  cloud: { reachable: true, lastContactAt: '2026-12-02T10:00:00Z', unreachableSince: null },
  firstSyncedAt: '2026-12-02T09:00:00Z',
  syncedAt: '2026-12-02T10:00:00Z',
  snapshot: null,
  local: null,
  pending: 0,
  filesWaiting: 0,
  sent: { applied: 0, same: 0, conflict: 0, refused: 0 },
  lastPush: null,
  blocks: { patients: 500, visits: 500, invoices: 500, expenses: 100 },
  error: null,
};

const COPY: BranchCopyRow = {
  _id: '6b105d04ebd87b2f7f5f079a',
  name: 'فرع المعادي',
  installation: 'inst',
  createdAt: '2026-12-02T09:00:00Z',
  revokedAt: null,
  lastSeenAt: '2026-12-02T10:00:00Z',
  version: '1.1.19',
  mode: 'following',
  pending: 0,
  lastPushAt: null,
  blocks: 4,
};

const CONFLICT: CopyConflict = {
  _id: 'c1',
  collection: 'patients',
  id: 'p1',
  copyName: 'فرع المعادي',
  at: '2026-12-02T11:00:00Z',
  resolvedAt: null,
  resolution: null,
  cloud: { _id: 'p1', code: 'P-00012', name: 'سارة أحمد', phone: '01333333333', updatedAt: { $date: '2026-12-02T10:59:00Z' } },
  branch: { _id: 'p1', code: 'P-00012', name: 'سارة أحمد', phone: '01222222222', updatedAt: { $date: '2026-12-02T10:58:00Z' } },
};

function fakeApi() {
  return {
    list: vi.fn(() => of({ copies: [COPY], conflicts: { open: 1 } })),
    conflicts: vi.fn(() => of([CONFLICT])),
    resolve: vi.fn(() => of({ resolved: true, resolution: 'branch' })),
    revoke: vi.fn(() => of({ ...COPY, revokedAt: '2026-12-02T12:00:00Z' })),
    register: vi.fn(() => of(COPY)),
    status: vi.fn(() => of(VIEW)),
  };
}

function fakeBridge(pc: Partial<CopyStatusOnPc> = {}) {
  return {
    version: 1,
    copyStatus: vi.fn(async () => ({ profile: 'online', canInstall: true, installed: false, otherServer: false, laboratory: null, onCopy: false, copy: null, ...pc })),
    installCopy: vi.fn(async () => ({ ok: true, version: '1.1.19' })),
    copyInstallLog: vi.fn(async () => []),
    copyRequest: vi.fn(async () => ({ ok: true, request: { installation: 'inst', signature: 'sig' } })),
    syncCopy: vi.fn(async () => ({})),
    returnToCloud: vi.fn(async () => ({ ok: false, reason: 'pending', pending: 2 })),
    pairCopy: vi.fn(async () => ({ ok: true })),
    unpairCopy: vi.fn(async () => ({ ok: true })),
    serverStatus: vi.fn(async () => ({ gateway: { enabled: false } })),
    serveNetwork: vi.fn(async () => ({ ok: true })),
    hostAdmin: vi.fn(async () => ({ ok: true, shown: 'dialog' })),
  };
}

function configure({ api = fakeApi(), bridge = null as unknown, init = null as InitResponse | null, granted = Object.values(PERM).filter((p) => p.startsWith('branch_copies:')) as string[], here = null as string | null } = {}) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: (p: string) => granted.includes(p), hasAny: () => true, hasAll: () => true } },
      { provide: BranchCopiesApi, useValue: api },
      { provide: DesktopService, useValue: { bridge, present: !!bridge } },
      { provide: FeaturesService, useValue: { init: signal(init) } },
      // This PC's own branch, as the header's chip chose it.
      { provide: CurrentBranchService, useValue: { id: signal(here) } },
    ] as never[],
  });
  return api;
}

async function settle(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }) {
  for (let i = 0; i < 4; i++) {
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
  fixture.detectChanges();
}

const text = (host: HTMLElement) => host.textContent ?? '';
const click = (host: HTMLElement, selector: string) => (host.querySelector(`${selector} button`) as HTMLButtonElement | null)?.click();

describe('working without internet (D37)', () => {
  it('lists what an outage left changed on both sides, field by field, and the copies', async () => {
    configure();
    const fixture = TestBed.createComponent(WorkingOfflinePage);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-copy-conflict]').length).toBe(1);
    // The phone differs; the bookkeeping fields are not offered to compare.
    const fields = [...host.querySelectorAll('[data-copy-conflict-field] td:first-child')].map((cell) => cell.textContent?.trim());
    expect(fields).toEqual(['phone']);
    expect(text(host)).toContain('01333333333');
    expect(text(host)).toContain('01222222222');
    expect(host.querySelector('[data-copy-take-branch]')).not.toBeNull();
    expect(host.querySelectorAll('[data-copy-row]').length).toBe(1);
    // In a browser: no "this PC" part.
    expect(host.querySelector('[data-copy-this-pc]')).toBeNull();
  });

  it('settles a conflict with the choice made, and removes a copy only on the second press', async () => {
    const api = configure();
    const fixture = TestBed.createComponent(WorkingOfflinePage);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    click(host, '[data-copy-take-branch]');
    await settle(fixture);
    expect(api.resolve).toHaveBeenCalledWith('c1', 'branch');
    expect(host.querySelectorAll('[data-copy-conflict]').length).toBe(0);
    expect(host.querySelector('[data-copy-no-conflicts]')).not.toBeNull();
    click(host, '[data-copy-revoke]');
    await settle(fixture);
    expect(api.revoke).not.toHaveBeenCalled();
    click(host, '[data-copy-revoke]');
    await settle(fixture);
    expect(api.revoke).toHaveBeenCalledWith(COPY._id);
  });

  it('without the permission to settle, shows the conflict but no choice', async () => {
    configure({ granted: [PERM.branchCopiesView] });
    const fixture = TestBed.createComponent(WorkingOfflinePage);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-conflict]')).not.toBeNull();
    expect(host.querySelector('[data-copy-take-branch]')).toBeNull();
    expect(host.querySelector('[data-copy-revoke]')).toBeNull();
  });

  it('in the desktop app, keeps a copy on this PC: installed by the shell, then registered with its own request', async () => {
    const bridge = fakeBridge();
    const api = configure({ bridge, init: { tenant: { _id: LAB, code: 'alandalus', name: { ar: 'الأندلس', en: 'Al-Andalus' } } } });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-what]')).not.toBeNull();
    click(host, '[data-copy-keep]');
    await settle(fixture);
    expect(bridge.installCopy).toHaveBeenCalledWith({ id: LAB, code: 'alandalus', name: { ar: 'الأندلس', en: 'Al-Andalus' } });
    expect(bridge.copyRequest).toHaveBeenCalled();
    expect(api.register).toHaveBeenCalledWith({ installation: 'inst', signature: 'sig' }, undefined, undefined);
  });

  const BRANCHES = [
    { _id: '6b105cf65ade3de3bc8439a1', name: { ar: 'المعادي', en: 'Maadi' } },
    { _id: '6b105cf65ade3de3bc8439a2', name: { ar: 'الهرم', en: 'Haram' } },
  ];
  const TENANT = { _id: LAB, code: 'alandalus', name: { ar: 'الأندلس', en: 'Al-Andalus' } };

  it('one copy per branch: a laboratory with branches names this PC’s, and nothing is installed without one', async () => {
    const bridge = fakeBridge();
    configure({ bridge, init: { tenant: TENANT, branches: BRANCHES } as unknown as InitResponse });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-branch]')).not.toBeNull();
    click(host, '[data-copy-keep]');
    await settle(fixture);
    expect(bridge.installCopy).not.toHaveBeenCalled();
    expect(host.querySelector('[data-copy-message]')?.textContent).toContain('lis.copy.pc.failed.branch-required');
  });

  it('registers the copy for this PC’s branch, and says which copy it replaced', async () => {
    const bridge = fakeBridge();
    const api = fakeApi();
    api.register = vi.fn(() => of({ ...COPY, replaced: [{ _id: 'old', name: 'RECEPTION-OLD' }] })) as never;
    configure({ api, bridge, init: { tenant: TENANT, branches: BRANCHES } as unknown as InitResponse, here: BRANCHES[1]._id });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    click(host, '[data-copy-keep]');
    await settle(fixture);
    expect(api.register).toHaveBeenCalledWith({ installation: 'inst', signature: 'sig' }, undefined, BRANCHES[1]._id);
    expect(host.querySelector('[data-copy-message]')?.textContent).toContain('lis.copy.pc.keptReplacing');
  });

  it('a laboratory with one branch needs no choice: the copy carries it', async () => {
    const bridge = fakeBridge();
    const api = configure({ bridge, init: { tenant: TENANT, branches: [BRANCHES[0]] } as unknown as InitResponse });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    click(fixture.nativeElement as HTMLElement, '[data-copy-keep]');
    await settle(fixture);
    expect(api.register).toHaveBeenCalledWith({ installation: 'inst', signature: 'sig' }, undefined, BRANCHES[0]._id);
  });

  it('says until when the copy may work on its own, and that a replaced one takes nothing', async () => {
    configure({ bridge: fakeBridge({ canInstall: false, installed: true, copy: { ...VIEW, lease: { state: 'valid', until: '2026-12-09T10:00:00Z' } } }) });
    let fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-lease]')?.getAttribute('data-state')).toBe('valid');

    configure({ bridge: fakeBridge({ canInstall: false, installed: true, copy: { ...VIEW, phase: 'removed', removed: { reason: 'replaced', at: '2026-12-03T10:00:00Z' } } }) });
    fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-removed]')?.getAttribute('data-reason')).toBe('replaced');
    expect(host.querySelector('[data-copy-lease]')).toBeNull();
  });

  it('the copies list names each copy’s branch, and a copy replaced by a newer one says so', async () => {
    const api = fakeApi();
    api.list = vi.fn(() => of({
      copies: [
        { ...COPY, branch: { _id: BRANCHES[0]._id, name: BRANCHES[0].name } },
        { ...COPY, _id: 'old', name: 'RECEPTION-OLD', revokedAt: '2026-12-03T09:00:00Z', revokeReason: 'replaced' as const, branch: { _id: BRANCHES[0]._id, name: BRANCHES[0].name } },
      ],
      conflicts: { open: 0 },
    }));
    configure({ api });
    const fixture = TestBed.createComponent(WorkingOfflinePage);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-copy-row] [data-copy-branch]')[0]?.textContent).toContain('المعادي');
    expect(host.querySelector('[data-reason="replaced"]')?.textContent).toContain('lis.copy.copies.replaced');
  });

  it('on a PC holding a copy, says how it follows the laboratory', async () => {
    configure({ bridge: fakeBridge({ canInstall: false, installed: true, copy: VIEW }) });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-state]')?.getAttribute('data-phase')).toBe('following');
    expect(host.querySelector('[data-copy-unregistered]')).toBeNull();
    expect(host.querySelector('[data-copy-keep]')).toBeNull();
  });

  it('a copy installed but not registered offers to register it', async () => {
    const view = { ...VIEW, phase: 'new' as const, firstSyncedAt: null, error: { reason: 'unknown', message: 'not a copy', at: '2026-12-02T10:00:00Z' } };
    configure({ bridge: fakeBridge({ canInstall: false, installed: true, copy: view }) });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-register]')).not.toBeNull();
  });

  it('a PC with a laboratory server of its own needs no copy', async () => {
    configure({ bridge: fakeBridge({ canInstall: false, otherServer: true, profile: 'standalone' }) });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-other-server]')).not.toBeNull();
  });
});

describe('the branch’s other PCs (D37 step 3)', () => {
  const type = (host: HTMLElement, selector: string, value: string) => {
    const input = host.querySelector(`${selector} input`) as HTMLInputElement;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('another PC of the branch pairs with the copy’s PC: its address, the code, and this laboratory', async () => {
    const bridge = fakeBridge();
    configure({ bridge, init: { tenant: { _id: LAB, code: 'alandalus', name: { ar: 'الأندلس', en: 'Al-Andalus' } } } });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-copy-pair-form]')).not.toBeNull();
    type(host, '[data-copy-pair-url]', 'https://192.168.1.20:8443');
    type(host, '[data-copy-pair-code-input]', 'ABCD-EFGH');
    await settle(fixture);
    click(host, '[data-copy-pair]');
    await settle(fixture);
    expect(bridge.pairCopy).toHaveBeenCalledWith('https://192.168.1.20:8443', 'ABCD-EFGH', 'alandalus');
  });

  it('a paired PC says where the copy is and how it stands, and unpairs only on the second press', async () => {
    const bridge = fakeBridge({ canInstall: false, paired: { url: 'https://reception:8443', fingerprint: 'fp' }, copy: VIEW });
    configure({ bridge });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    const host = fixture.nativeElement as HTMLElement;
    expect(text(host)).toContain('https://reception:8443');
    expect(host.querySelector('[data-copy-paired-state]')?.textContent).toContain('lis.copy.phases.following');
    expect(host.querySelector('[data-copy-keep]')).toBeNull();
    click(host, '[data-copy-unpair]');
    await settle(fixture);
    expect(bridge.unpairCopy).not.toHaveBeenCalled();
    click(host, '[data-copy-unpair]');
    await settle(fixture);
    expect(bridge.unpairCopy).toHaveBeenCalled();
  });

  it('a paired PC whose copy PC does not answer says so', async () => {
    configure({ bridge: fakeBridge({ canInstall: false, paired: { url: 'https://reception:8443', fingerprint: 'fp' }, copy: null }) });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-paired-down]')).not.toBeNull();
  });

  it('the copy’s PC opens the copy to the branch, then pairs and lists its PCs', async () => {
    const closed = fakeBridge();
    configure({ bridge: closed });
    let fixture = TestBed.createComponent(CopyBranchPcs);
    await settle(fixture);
    let host = fixture.nativeElement as HTMLElement;
    click(host, '[data-copy-serve-network]');
    await settle(fixture);
    expect(closed.serveNetwork).toHaveBeenCalled();

    const open = fakeBridge();
    open.serverStatus.mockImplementation(async () => ({
      gateway: { enabled: true, addresses: ['https://reception:8443', 'https://192.168.1.20:8443'], fingerprint: 'AB:CD', devices: [{ id: 'd1', name: 'BENCH-PC', pairedAt: '2026-12-02T10:00:00Z' }] },
    }) as never);
    configure({ bridge: open });
    fixture = TestBed.createComponent(CopyBranchPcs);
    await settle(fixture);
    host = fixture.nativeElement as HTMLElement;
    expect(host.querySelectorAll('[data-copy-address]').length).toBe(2);
    expect(host.querySelectorAll('[data-copy-branch-pc]').length).toBe(1);
    click(host, '[data-copy-pair-code]');
    await settle(fixture);
    expect(open.hostAdmin).toHaveBeenCalledWith('pair');
    click(host, '[data-copy-branch-remove]');
    await settle(fixture);
    click(host, '[data-copy-branch-remove]');
    await settle(fixture);
    expect(open.hostAdmin).toHaveBeenCalledWith('revoke', 'd1');
  });

  it('on the copy’s PC, the card holds the branch’s PCs', async () => {
    configure({ bridge: fakeBridge({ canInstall: false, installed: true, copy: VIEW }) });
    const fixture = TestBed.createComponent(CopyThisPc);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-branch-pcs]')).not.toBeNull();
  });
});

describe('the copy banner', () => {
  const render = async (view: CopyView, bridge: unknown = null) => {
    configure({ api: { ...fakeApi(), status: vi.fn(() => of(view)) }, bridge, init: { deployment: 'copy', copy: view } });
    const fixture = TestBed.createComponent(CopyBanner);
    await settle(fixture);
    return fixture.nativeElement as HTMLElement;
  };

  it('is silent anywhere but a copy', async () => {
    configure({ init: { deployment: 'cloud' } });
    const fixture = TestBed.createComponent(CopyBanner);
    await settle(fixture);
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-copy-banner]')).toBeNull();
  });

  it('offline: what waits, and a warning when a kind of number runs low — no way back yet', async () => {
    const host = await render(
      { ...VIEW, phase: 'local', writable: true, pending: 3, cloud: { reachable: false, lastContactAt: null, unreachableSince: '2026-12-02T10:00:00Z' }, blocks: { patients: 400, visits: 12, invoices: 400 } },
      fakeBridge(),
    );
    expect(host.querySelector('[data-copy-banner]')?.getAttribute('data-phase')).toBe('local');
    expect(text(host)).toContain('lis.copy.banner.offline');
    expect(host.querySelectorAll('[data-copy-blocks-low]').length).toBe(1);
    expect(host.querySelector('[data-copy-back-online]')).toBeNull();
  });

  const cut = { reachable: false, lastContactAt: '2026-12-02T10:00:00Z', unreachableSince: '2026-12-02T10:01:00Z' };

  it('offline: until when the copy may work on its own', async () => {
    const until = new Date(Date.now() + 5 * 24 * 3600_000).toISOString();
    const host = await render({ ...VIEW, phase: 'local', writable: true, cloud: cut, lease: { state: 'valid', until } });
    expect(host.querySelector('[data-copy-lease]')?.getAttribute('data-low')).toBe('false');
    expect(text(host)).toContain('lis.copy.banner.leaseUntil');
    const soon = new Date(Date.now() + 3 * 3600_000).toISOString();
    const late = await render({ ...VIEW, phase: 'local', writable: true, cloud: cut, lease: { state: 'valid', until: soon } });
    expect(late.querySelector('[data-copy-lease]')?.getAttribute('data-low')).toBe('true');
  });

  it('its week over, or another PC keeping the branch’s copy: no new work, and why', async () => {
    let host = await render({ ...VIEW, phase: 'local', writable: false, pending: 4, cloud: cut, lease: { state: 'expired', until: '2026-12-01T10:00:00Z' } });
    expect(text(host)).toContain('lis.copy.banner.leaseOver');
    expect(text(host)).toContain('lis.copy.banner.lease.expired');
    expect(host.querySelector('[data-copy-lease]')).toBeNull();
    host = await render({ ...VIEW, phase: 'local', writable: false, cloud: cut, lease: { state: 'clock', until: '2026-12-09T10:00:00Z' } });
    expect(text(host)).toContain('lis.copy.banner.lease.clock');
    host = await render({ ...VIEW, phase: 'removed', removed: { reason: 'replaced', at: '2026-12-03T10:00:00Z' } });
    expect(text(host)).toContain('lis.copy.banner.removed');
    expect(text(host)).toContain('lis.copy.banner.replacedHint');
  });

  it('the internet back: Back online, and why not yet when the copy says so', async () => {
    const bridge = fakeBridge();
    const host = await render({ ...VIEW, phase: 'local', writable: true, pending: 2 }, bridge);
    expect(host.querySelector('[data-copy-back-online]')).not.toBeNull();
    click(host, '[data-copy-back-online]');
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(bridge.returnToCloud).toHaveBeenCalled();
  });
});

describe('the copy’s words', () => {
  it('compares only the fields a person changed', () => {
    expect(differingFields({ _id: 1, a: 1, b: { x: 1 }, updatedAt: 1 }, { _id: 1, a: 1, b: { x: 2 }, updatedAt: 2 })).toEqual(['b']);
    expect(differingFields(null, { name: 'x' })).toEqual(['name']);
  });

  it('exist in both bundles, every key the screens name', () => {
    const keysOf = (value: unknown, prefix = ''): string[] =>
      value && typeof value === 'object' ? Object.entries(value).flatMap(([key, inner]) => keysOf(inner, prefix ? `${prefix}.${key}` : key)) : [prefix];
    const ar = new Set(keysOf((arBundle as any).lis.copy));
    const en = new Set(keysOf((enBundle as any).lis.copy));
    expect([...ar].sort()).toEqual([...en].sort());
    for (const key of ['branch.serve', 'branch.failed.update-server', 'pc.pairFailed.other-laboratory', 'pc.pair', 'refused.following', 'refused.online-only', 'refused.no-numbers', 'banner.notYet.pending', 'pc.failed.server-here', 'conflicts.takeBranch', 'phases.local', 'kinds.expenses', 'phases.removed', 'refused.lease', 'refused.removed', 'banner.leaseUntil', 'banner.leaseLow', 'banner.lease.expired', 'banner.lease.missing', 'banner.lease.clock', 'banner.lease.plan', 'banner.removed', 'banner.replacedHint', 'banner.removedHint', 'pc.branch', 'pc.keptReplacing', 'pc.failed.branch-required', 'pc.failed.branch', 'pc.removed.replaced', 'pc.leaseUntil', 'pc.leaseNone', 'copies.branch', 'copies.replaced']) {
      expect(ar.has(key), key).toBe(true);
    }
    expect((arBundle as any).lis.thisPc.tabs.copy).toBeTruthy();
    expect((enBundle as any).lis.thisPc.tabs.copy).toBeTruthy();
  });
});
