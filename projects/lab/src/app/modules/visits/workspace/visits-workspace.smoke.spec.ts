import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService, provideModal } from '@space/ui-modal';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../../app.routes';
import { VisitItem, VisitRow } from '../data-access/visits.models';
import { VisitWorkspace } from './visit-workspace';
import { VisitsPage } from '../list/visits-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(routes: Routes = [], granted: (key: string) => boolean = () => true): void {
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
      provideRouter(routes),
      ...provideModal(),
      // Every button is rendered, so every branch of the template is exercised.
      { provide: PermissionsService, useValue: { has: granted, hasAny: () => true, hasAll: () => true } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
    ] as never[],
  });
}

function visit(id: string, name: string): VisitRow {
  return {
    _id: id,
    code: `V-${id}`,
    patient: { _id: `p-${id}`, name, code: `P-${id}`, phone: '01000000000' },
    status: 'in_progress',
    priority: 'urgent',
    createdAt: '2026-09-15T08:00:00.000Z',
  } as unknown as VisitRow;
}

const test = { _id: 't1', name: 'CBC', code: 'CBC', sampleType: 'blood', turnaroundTime: 4 };

/** One test at each step, and a result carrying a critical and a high reading. */
const ITEMS: VisitItem[] = [
  { _id: 'i1', visit: 'v1', test, status: 'pending', price: 65 },
  { _id: 'i2', visit: 'v1', test, status: 'sample_collected', price: 65, sample: { barcode: 'B-2' } },
  {
    _id: 'i3',
    visit: 'v1',
    test,
    status: 'resulted',
    price: 65,
    result: {
      _id: 'r3',
      status: 'resulted',
      items: [
        { parameter: 'hgb', value: '5.9', flag: 'critical_low' },
        { parameter: 'wbc', value: '12.4', flag: 'high' },
      ],
    },
  },
  { _id: 'i4', visit: 'v1', test, status: 'verified', price: 65, result: { _id: 'r4', status: 'verified' } },
] as VisitItem[];

/**
 * The visit's actions menu, OPENED. Its items render in the CDK overlay, not
 * inside the component, so they are read from the document.
 */
async function openActions(fixture: { detectChanges(): void; whenStable(): Promise<unknown> }, root: Element) {
  root.querySelector<HTMLButtonElement>('[data-visit-actions] button')!.click();
  fixture.detectChanges();
  await fixture.whenStable();
  const items = Array.from(document.querySelectorAll<HTMLElement>('.cdk-overlay-container [data-visit-action]'));
  return {
    keys: items.map((item) => item.getAttribute('data-visit-action')),
    text: items.map((item) => item.textContent ?? '').join(' '),
    /** A menu item's click lands on its inner row, which is what emits `clicked`. */
    choose: (key: string) => items.find((item) => item.getAttribute('data-visit-action') === key)!.querySelector('div')!.click(),
  };
}

function answer(http: HttpTestingController, id: string, name: string, items: VisitItem[]): void {
  for (const request of http.match((req) => req.url.endsWith(`/visits/${id}`))) {
    request.flush(visit(id, name));
  }
  for (const request of http.match((req) => req.url.endsWith(`/visits/${id}/items`))) {
    request.flush(items);
  }
}

/**
 * The split visits screen: the list beside the open visit. Rendered in each
 * state its templates branch on, because each branch is a separate place a
 * mistyped binding can throw — and a thrown template is a blank screen.
 */
describe('the visits screen', () => {
  it('shows the list and asks for a visit when none is open', async () => {
    configure([{ path: 'visits', component: VisitsPage }]);
    const harness = await RouterTestingHarness.create('/visits');
    expect(harness.routeNativeElement?.textContent).toContain('lis.visits.workspace.pickTitle');
  });

  it('opens an old /visits/:id link beside the list, with each test offering its next step', async () => {
    // The app's own redirect, not a copy of it: a copy would pass while the real one broke.
    const redirect = (routes.find((route) => route.path === '' && !!route.children))!.children?.find((route) => route.path === 'visits/:id');
    expect(redirect).toBeDefined();
    configure([{ path: 'visits', component: VisitsPage }, redirect!]);
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/visits/v1');
    expect(TestBed.inject(Router).url).toBe('/visits?selected=v1');

    answer(TestBed.inject(HttpTestingController), 'v1', 'Sara Ali', ITEMS);
    await harness.fixture.whenStable();
    harness.detectChanges();

    const text = harness.routeNativeElement?.textContent ?? '';
    expect(text).toContain('Sara Ali');
    expect(text).toContain('lis.results.enter'); //           sample collected
    expect(text).toContain('lis.results.amend'); //           resulted, can still be amended
    expect(text).toContain('lis.results.verify'); //          resulted
    expect(text).toContain('lis.visits.workspace.critical');
    expect(text).toContain('lis.results.abnormalCount');
    expect(text).not.toContain('lis.visits.workspace.pickTitle');

    // The visit's own actions sit in ONE menu, not a row of buttons.
    const menu = await openActions(harness.fixture, harness.routeNativeElement!);
    expect(menu.keys).toEqual(['collect', 'verifyAll', 'addTests', 'edit', 'report', 'whatsapp', 'labels', 'refresh']);
    expect(menu.text).toContain('lis.visits.collectSamples.action'); // pending — collected for the whole visit
    expect(menu.text).toContain('lis.whatsapp.send.action'); //      one verified, and the same report on WhatsApp
  });
});

describe('the visit workspace', () => {
  it('drops a slow answer for the previous visit when another is picked', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    fixture.componentRef.setInput('visitId', 'v2');
    fixture.detectChanges();

    const stale = http.match((req) => req.url.includes('/visits/v1'));
    expect(stale.length).toBe(2);
    expect(stale.every((request) => request.cancelled)).toBe(true);

    answer(http, 'v2', 'Omar Hassan', []);
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('Omar Hassan');
    expect(text).toContain('common.noData');
  });

  it('offers no sign-off and no report while nothing has been entered', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', [ITEMS[0]]);
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).not.toContain('lis.results.verify');
    const menu = await openActions(fixture, fixture.nativeElement as HTMLElement);
    expect(menu.keys).toContain('collect');
    expect(menu.keys).not.toContain('verifyAll');
    expect(menu.keys).not.toContain('report');
    expect(menu.keys).not.toContain('whatsapp');
  });

  it('never offers WhatsApp for a cancelled visit, even with results signed off', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    http.expectOne((req) => req.url.endsWith('/visits/v1')).flush({ ...visit('v1', 'Sara Ali'), status: 'cancelled' });
    http.expectOne((req) => req.url.endsWith('/visits/v1/items')).flush([ITEMS[3]]);
    await fixture.whenStable();
    fixture.detectChanges();

    const menu = await openActions(fixture, fixture.nativeElement as HTMLElement);
    expect(menu.keys).toContain('report');
    expect(menu.keys).not.toContain('whatsapp');
  });

  it('clears the panel when the selection is cleared', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', ITEMS);
    await fixture.whenStable();
    fixture.componentRef.setInput('visitId', null);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const text = (fixture.nativeElement as HTMLElement).textContent ?? '';
    expect(text).toContain('lis.visits.workspace.pickTitle');
    expect(text).not.toContain('Sara Ali');
  });

  it('cancels a visit: asks, sends it, then shows it cancelled with every step withdrawn', async () => {
    configure();
    const asked: string[] = [];
    TestBed.overrideProvider(ConfirmService, {
      useValue: {
        ask: async (options: { titleKey: string; action?: () => unknown }) => {
          asked.push(options.titleKey);
          const work = options.action?.() as Observable<unknown> | undefined;
          if (work) await new Promise((resolve, reject) => work.subscribe({ complete: () => resolve(null), error: reject }));
          return true;
        },
      },
    });
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    let changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    const untouched = [ITEMS[0], ITEMS[1]];
    answer(http, 'v1', 'Sara Ali', untouched);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-visit-cancelled]')).toBeNull();
    const menu = await openActions(fixture, host);
    // Set apart at the bottom, under its own divider.
    expect(menu.keys.at(-1)).toBe('cancel');
    menu.choose('cancel');
    await Promise.resolve();
    expect(asked).toEqual(['lis.visits.cancel.title']);
    http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/visits/v1/cancel')).flush({ ...visit('v1', 'Sara Ali'), status: 'cancelled' });
    await fixture.whenStable();

    // Read again, and the list beside it told: its status badge changed.
    expect(changed).toBe(1);
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/visits/v1')).flush({
      ...visit('v1', 'Sara Ali'),
      status: 'cancelled',
      cancelledAt: '2026-09-30T11:00:00.000Z',
      cancelledBy: { _id: 'u1', username: 'reception', name: { ar: 'موظف الاستقبال', en: 'Reception desk' } },
      cancelReason: 'patient left',
    });
    http.expectOne((req) => req.method === 'GET' && req.url.endsWith('/visits/v1/items')).flush(untouched);
    await fixture.whenStable();
    fixture.detectChanges();

    const banner = host.querySelector('[data-visit-cancelled]');
    expect(banner?.textContent).toContain('lis.visits.cancel.banner');
    expect(banner?.textContent).toContain('patient left');
    // The name is { ar, en } — handed to the banner in the page's language, never as [object Object].
    expect((fixture.componentInstance as unknown as { cancelledBy: () => string | null }).cancelledBy()).toMatch(/^(موظف الاستقبال|Reception desk)$/);
    const text = host.textContent ?? '';
    expect(text).toContain('lis.visit.cancelled');
    expect(text).not.toContain('lis.results.enter');
    expect(host.querySelector('[data-remove-test]')).toBeNull();
    // Nothing left to do on it but read it again.
    const after = await openActions(fixture, host);
    expect(after.keys).toEqual(['refresh']);
  });

  it('offers no cancel once a result was entered on any test', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', ITEMS);
    await fixture.whenStable();
    fixture.detectChanges();

    const menu = await openActions(fixture, fixture.nativeElement as HTMLElement);
    expect(menu.keys).not.toContain('cancel');
  });

  it('offers only what the signed-in role may do — the menu checks every permission its buttons did', async () => {
    // A receptionist who may see visits and nothing more.
    configure([], () => false);
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', [ITEMS[0], ITEMS[3]]);
    await fixture.whenStable();
    fixture.detectChanges();

    const menu = await openActions(fixture, fixture.nativeElement as HTMLElement);
    // Labels and a fresh read need nothing; everything else names a permission.
    expect(menu.keys).toEqual(['labels', 'refresh']);
  });
});
