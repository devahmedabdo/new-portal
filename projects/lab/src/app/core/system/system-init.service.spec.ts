import { computed, signal, WritableSignal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { PermissionsService } from '@space/core-permissions';
import { of } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { CriticalAlertsApi } from '../../modules/results/data-access/results.api';
import { AuthService } from '../auth/auth.service';
import { NotificationsService } from '../layout/components/notifications/notifications.service';
import { FeaturesService } from './features.service';
import { SystemInitService } from './system-init.service';

/**
 * The session bootstrap follows WHICH lab is signed in: loaded once for it,
 * dropped at sign-out, and redone for a different lab signed into without a
 * reload — never re-run for a token refresh of the same one.
 */
describe('SystemInitService — following the session', () => {
  let token: WritableSignal<string | null>;
  let tenant: WritableSignal<{ _id: string } | null>;
  let calls: string[];
  let system: SystemInitService;

  beforeEach(() => {
    token = signal<string | null>('t1');
    tenant = signal<{ _id: string } | null>({ _id: 'lab-a' });
    calls = [];

    const auth = {
      isAuthenticated: computed(() => token() !== null && tenant() !== null),
      tenantInfo: computed(() => tenant()),
    };
    const features = {
      load: () => calls.push('features.load'),
      reset: () => calls.push('features.reset'),
    };

    TestBed.resetTestingModule();
    TestBed.configureTestingModule({
      providers: [
        { provide: AuthService, useValue: auth },
        { provide: FeaturesService, useValue: features },
        { provide: NotificationsService, useValue: { refreshCount: () => calls.push('count') } },
        { provide: CriticalAlertsApi, useValue: { pending: () => of([]) } },
        { provide: PermissionsService, useValue: { has: () => true } },
      ],
    });
    system = TestBed.inject(SystemInitService);
  });

  it('loads once at start-up, whether app.config or the effect gets there first', () => {
    system.load();
    TestBed.tick();
    system.load();
    TestBed.tick();
    expect(calls.filter((c) => c === 'features.load')).toHaveLength(1);
    expect(calls).toContain('count');
  });

  it('does not reload for a token refresh of the same lab', () => {
    TestBed.tick();
    token.set('t2');
    tenant.set({ _id: 'lab-a' });
    TestBed.tick();
    expect(calls.filter((c) => c === 'features.load')).toHaveLength(1);
  });

  it('drops the plan at sign-out and loads it again at the next sign-in', () => {
    TestBed.tick();
    token.set(null);
    TestBed.tick();
    expect(calls).toEqual(['features.load', 'count', 'features.reset']);

    token.set('t3');
    TestBed.tick();
    expect(calls.filter((c) => c === 'features.load')).toHaveLength(2);
  });

  it('reloads for another lab signed into without a reload', () => {
    TestBed.tick();
    tenant.set({ _id: 'lab-b' });
    TestBed.tick();
    expect(calls).toEqual(['features.load', 'count', 'features.reset', 'features.load', 'count']);
  });
});
