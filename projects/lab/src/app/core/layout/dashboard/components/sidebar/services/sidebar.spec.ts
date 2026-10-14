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

  function whatsapp(): ResolvedSidebarLink | undefined {
    return (sidebar.sidebar() as SidebarSection[])
      .flatMap((section) => section.items as ResolvedSidebarLink[])
      .find((item) => item.id === 'sidebar.whatsapp');
  }

  it('shows WhatsApp, with its two pages, before /init has answered', () => {
    expect(whatsapp()?.submenu?.map((link) => link.link)).toEqual(['/whatsapp', '/whatsapp/messages']);
  });

  it('hides it once /init says the plan does not include it', () => {
    features.load();
    expect(whatsapp()).toBeDefined();

    init.next({ features: { [FEATURE.labsCore]: true } });
    expect(whatsapp()).toBeUndefined();
  });

  it('keeps it when the plan includes it', () => {
    features.load();
    init.next({ features: { [FEATURE.whatsapp]: true } });
    expect(whatsapp()).toBeDefined();
  });

  it('keeps it when /init fails — the server still answers 402', () => {
    features.load();
    init.error(new Error('offline'));
    expect(whatsapp()).toBeDefined();
  });

  it('still needs the permission: a plan feature never grants a screen', () => {
    features.load();
    init.next({ features: { [FEATURE.whatsapp]: true } });
    granted.set({});
    expect(whatsapp()).toBeUndefined();
  });

  it('leaves entries with no feature alone', () => {
    features.load();
    init.next({ features: {} });
    const ids = (sidebar.sidebar() as SidebarSection[]).flatMap((s) => s.items.map((i) => i.id));
    expect(ids).toContain('/');
    expect(ids).toContain('/exports');
  });
});

/**
 * A report needs `analytics:view` AND the view of what it reads, and its link
 * says so with a LIST of permissions — all of them, not any one. A role with
 * the reports and the patients sees the patients report, and no revenue.
 */
describe('the sidebar — reports', () => {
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

  function reports(): ResolvedSidebarLink[] | undefined {
    return (sidebar.sidebar() as SidebarSection[]).find((section) => section.id === 'sidebar.sections.reports')
      ?.items as ResolvedSidebarLink[] | undefined;
  }

  it('lists a report only to a role that holds everything it needs', () => {
    granted.set({ [PERM.analyticsView]: true, [PERM.patientsView]: true, [PERM.invoicesView]: false });
    const items = reports()!;
    expect(items.map((item) => item.id)).toEqual(['/analytics', 'sidebar.analytics.work']);
    expect(items[1].submenu?.map((link) => link.link)).toEqual(['/analytics/patients']);
  });

  it('shows no report, and no section, to a role that may read the data but not the reports', () => {
    granted.set({ [PERM.invoicesView]: true, [PERM.patientsView]: true });
    expect(reports()).toBeUndefined();
  });
});
