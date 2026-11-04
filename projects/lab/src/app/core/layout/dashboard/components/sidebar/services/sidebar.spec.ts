import { signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { Subject } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { AuthService } from '../../../../../auth/auth.service';
import { PERM } from '../../../../../permissions/perm-keys';
import { ApiService } from '../../../../../services/api.service';
import { FEATURE, FeaturesService, InitResponse } from '../../../../../system/features.service';
import { ResolvedSidebarLink, SidebarSection } from '../interfaces/sidebar.interface';
import { SidebarConfigService } from './sidebar-config.service';
import { SidebarServices } from './sidebar';

/**
 * The menu hides what the lab's PLAN does not include, on top of what the
 * user's ROLE does not allow — and it does so reactively: `/init` answers after
 * the shell has drawn, so the entry must disappear (or stay) when it arrives,
 * not on the next reload.
 */
describe('the sidebar — plan features', () => {
  let granted: WritableSignal<Record<string, boolean>>;
  let init: Subject<InitResponse>;
  let sidebar: SidebarServices;
  let features: FeaturesService;

  beforeEach(() => {
    granted = signal<Record<string, boolean>>({ [PERM.whatsappView]: true });
    init = new Subject<InitResponse>();

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { get: () => init.asObservable() } },
        { provide: ViewportService, useValue: { isMobile: signal(false) } },
        { provide: AuthService, useValue: {} },
        {
          provide: SidebarConfigService,
          useValue: { isLoaded: signal(true), config: signal(null) },
        },
        // Reads a signal, as the real one does, so a change redraws the menu.
        { provide: PermissionsService, useValue: { has: (key: string) => !!granted()[key] } },
      ],
    });
    sidebar = TestBed.inject(SidebarServices);
    features = TestBed.inject(FeaturesService);
  });

  /** WhatsApp's two screens, as the Settings menu offers them. */
  function whatsapp(): string[] {
    const settings = (sidebar.sidebar() as SidebarSection[])
      .flatMap((section) => section.items as ResolvedSidebarLink[])
      .find((item) => item.id === '/settings');
    return (settings?.hub ?? []).map((link) => link.link!).filter((link) => link.startsWith('/whatsapp'));
  }

  it('offers WhatsApp, with its two pages, before /init has answered', () => {
    expect(whatsapp()).toEqual(['/whatsapp', '/whatsapp/messages']);
  });

  it('hides it once /init says the plan does not include it', () => {
    features.load();
    expect(whatsapp()).toHaveLength(2);

    init.next({ features: { [FEATURE.labsCore]: true } });
    expect(whatsapp()).toEqual([]);
  });

  it('keeps it when the plan includes it', () => {
    features.load();
    init.next({ features: { [FEATURE.whatsapp]: true } });
    expect(whatsapp()).toHaveLength(2);
  });

  it('keeps it when /init fails — the server still answers 402', () => {
    features.load();
    init.error(new Error('offline'));
    expect(whatsapp()).toHaveLength(2);
  });

  it('still needs the permission: a plan feature never grants a screen', () => {
    features.load();
    init.next({ features: { [FEATURE.whatsapp]: true } });
    granted.set({});
    expect(whatsapp()).toEqual([]);
  });

  it('leaves entries with no feature alone', () => {
    features.load();
    init.next({ features: {} });
    const items = (sidebar.sidebar() as SidebarSection[]).flatMap((s) => s.items as ResolvedSidebarLink[]);
    expect(items.map((i) => i.id)).toContain('/');
    expect(items.find((i) => i.id === '/settings')?.hub?.map((l) => l.link)).toContain('/exports');
  });
});

/**
 * A report needs `analytics:view` AND the view of what it reads, and its link
 * says so with a LIST of permissions — all of them, not any one. A role with
 * the reports and the patients sees the patients report, and no revenue.
 */
describe('the sidebar — reports and menus', () => {
  let granted: WritableSignal<Record<string, boolean>>;
  let sidebar: SidebarServices;

  beforeEach(() => {
    granted = signal<Record<string, boolean>>({});
    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: ApiService, useValue: { get: () => new Subject<InitResponse>().asObservable() } },
        { provide: ViewportService, useValue: { isMobile: signal(false) } },
        { provide: AuthService, useValue: {} },
        { provide: SidebarConfigService, useValue: { isLoaded: signal(true), config: signal(null) } },
        { provide: PermissionsService, useValue: { has: (key: string) => !!granted()[key] } },
      ],
    });
    sidebar = TestBed.inject(SidebarServices);
  });

  function entry(id: string): ResolvedSidebarLink | undefined {
    return (sidebar.sidebar() as SidebarSection[])
      .flatMap((section) => section.items as ResolvedSidebarLink[])
      .find((item) => item.id === id);
  }

  it('counts a report only for a role that holds everything it needs', () => {
    granted.set({ [PERM.analyticsView]: true, [PERM.patientsView]: true, [PERM.invoicesView]: false });
    expect(entry('/analytics')?.hub?.map((link) => link.link)).toEqual(['/analytics/patients']);
  });

  it('shows no Reports entry to a role that may read the data but not the reports', () => {
    granted.set({ [PERM.invoicesView]: true, [PERM.patientsView]: true });
    expect(entry('/analytics')).toBeUndefined();
  });

  it('a menu is one entry, there while any screen on its page is open to the role', () => {
    granted.set({});
    expect(entry('/accounting')).toBeUndefined();
    expect(entry('/catalogue')).toBeUndefined();

    granted.set({ [PERM.invoicesView]: true, [PERM.testDefinitionsView]: true });
    expect(entry('/accounting')).toMatchObject({ link: '/accounting', hub: [expect.objectContaining({ link: '/invoices' })] });
    expect(entry('/catalogue')?.hub?.map((link) => link.link)).toEqual(['/test-definitions']);
    // The screens themselves are no longer entries of their own.
    expect(entry('/invoices')).toBeUndefined();
    expect(entry('/test-definitions')).toBeUndefined();
  });
});
