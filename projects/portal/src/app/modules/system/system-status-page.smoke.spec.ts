import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { Observable, of, throwError } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { SystemStatus, SystemStatusApi } from './data-access/system-status.api';
import { healthyStatus } from './system-status.fixture';
import { SystemStatusPage } from './system-status-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** The API, answering whatever the test puts next. */
class FakeApi {
  answer: () => Observable<SystemStatus> = () => of(healthyStatus());
  calls = 0;
  status(): Observable<SystemStatus> {
    this.calls++;
    return this.answer();
  }
}

let fixture: ComponentFixture<SystemStatusPage> | null = null;

async function render(api: FakeApi): Promise<ComponentFixture<SystemStatusPage>> {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'en', reRenderOnLangChange: false }, loader: EchoLoader }),
      { provide: SystemStatusApi, useValue: api },
    ] as never[],
  });
  fixture = TestBed.createComponent(SystemStatusPage);
  fixture.detectChanges();
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

const el = (f: ComponentFixture<unknown>) => f.nativeElement as HTMLElement;
const attr = (f: ComponentFixture<unknown>, selector: string, name: string) => el(f).querySelector(selector)?.getAttribute(name) ?? null;

afterEach(() => {
  // Its timers (the next look, the clock) stop with it.
  fixture?.destroy();
  fixture = null;
});

describe('the servers status page', () => {
  it('every part running: the verdict, the count, the map flowing, a card and a line for each', async () => {
    const f = await render(new FakeApi());
    expect(attr(f, '[data-system-verdict]', 'data-verdict')).toBe('operational');
    expect(el(f).querySelector('[data-system-count]')?.textContent?.replace(/\s+/g, '')).toBe('8/8portal.system.running');
    expect(attr(f, '[data-map-node="lab"]', 'data-state')).toBe('up');
    expect(attr(f, '[data-link="lab-mongo"]', 'data-link-state')).toBe('flowing');
    for (const key of ['admin', 'lab', 'whatsapp', 'party', 'worker', 'mongo', 'redis', 'host']) {
      expect(el(f).querySelector(`[data-system-part="${key}"]`), key).toBeTruthy();
    }
    // A line for each part with an answer time: lab, WhatsApp, party, MongoDB, Redis.
    expect(el(f).querySelectorAll('[data-sparkline]')).toHaveLength(5);
    expect(el(f).querySelectorAll('[data-queue]')).toHaveLength(4);
    expect(el(f).querySelector('[data-system-health-db]')?.textContent).toContain('portal.system.fields.databaseOk');
    expect(el(f).querySelector('[data-system-unreachable]')).toBeNull();
    expect(el(f).querySelector('[data-system-checked]')?.textContent).toContain('portal.system.next');
  });

  it('an outage: the database down breaks every line into it, and the problems lead to their cards', async () => {
    const api = new FakeApi();
    api.answer = () => {
      const status = healthyStatus();
      status.verdict = 'outage';
      status.problems = ['lab', 'mongo'];
      status.mongo = { ...status.mongo, state: 'down', latencyMs: null, error: 'connection refused' };
      status.services = status.services.map((s) =>
        s.key === 'lab' ? { ...s, state: 'degraded' as const, httpStatus: 503, health: { status: 'degraded', database: { reachable: false, primary: false } } } : s,
      );
      return of(status);
    };
    const f = await render(api);
    expect(attr(f, '[data-system-verdict]', 'data-verdict')).toBe('outage');
    expect(attr(f, '[data-map-node="mongo"]', 'data-state')).toBe('down');
    expect(attr(f, '[data-link="lab-mongo"]', 'data-link-state')).toBe('broken');
    expect(attr(f, '[data-link="worker-mongo"]', 'data-link-state')).toBe('broken');
    expect(attr(f, '[data-link="lab-redis"]', 'data-link-state')).toBe('strained');
    expect(attr(f, '[data-link="admin-redis"]', 'data-link-state')).toBe('flowing');
    expect(el(f).querySelector('[data-system-health-db]')?.textContent).toContain('portal.system.fields.databaseLost');
    expect(el(f).querySelector('[data-system-part="mongo"]')?.textContent).toContain('connection refused');

    const chips = el(f).querySelectorAll<HTMLButtonElement>('[data-system-problems] button');
    expect(chips).toHaveLength(2);
    chips[1].click();
    f.detectChanges();
    expect(el(f).querySelector('[data-system-part="mongo"]')?.classList.contains('ring-2')).toBe(true);
  });

  it('the admin API stops answering: says so, and keeps the last look — dimmed, with its time', async () => {
    const api = new FakeApi();
    const f = await render(api);
    api.answer = () => throwError(() => new Error('Http failure response: 0 Unknown Error'));
    (el(f).querySelector('[data-system-refresh] button') as HTMLButtonElement | null)?.click();
    await f.whenStable();
    f.detectChanges();
    expect(attr(f, '[data-system-verdict]', 'data-verdict')).toBe('unreachable');
    expect(el(f).querySelector('[data-system-unreachable]')?.textContent).toContain('portal.system.lastSeen');
    expect(el(f).querySelector('[data-system-part="lab"]'), 'the last look stays').toBeTruthy();
    expect(api.calls).toBe(2);
  });

  it('a service this platform does not run is "not set up", its line idle, and it counts for nothing', async () => {
    const api = new FakeApi();
    api.answer = () => {
      const status = healthyStatus();
      status.services = status.services.map((s) => (s.key === 'whatsapp' ? { ...s, state: 'unconfigured' as const, url: null, latencyMs: null, httpStatus: null } : s));
      return of(status);
    };
    const f = await render(api);
    expect(attr(f, '[data-link="lab-whatsapp"]', 'data-link-state')).toBe('idle');
    expect(el(f).querySelector('[data-system-part="whatsapp"]')?.textContent).toContain('portal.system.notSetUp');
    expect(el(f).querySelector('[data-system-count]')?.textContent?.replace(/\s+/g, '')).toBe('7/7portal.system.running');
  });

  it('paused, it stops looking until resumed', async () => {
    const api = new FakeApi();
    const f = await render(api);
    (el(f).querySelector('[data-system-pause] button') as HTMLButtonElement | null)?.click();
    f.detectChanges();
    expect(el(f).querySelector('[data-system-checked]')?.textContent).toContain('portal.system.pausedNote');
    expect(api.calls).toBe(1);
    (el(f).querySelector('[data-system-pause] button') as HTMLButtonElement | null)?.click();
    await f.whenStable();
    f.detectChanges();
    expect(api.calls).toBe(2);
  });
});
