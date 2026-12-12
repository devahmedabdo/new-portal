import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ViewportService } from '@space/core-bootstrap';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService, ModalService, provideModal } from '@space/ui-modal';
import { DataTableProvider, EXPORT_API_CLIENT, ListStore, presetRange } from '@space/ui-entity';
import { EMPTY, Observable, of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../../app.routes';
import { PERM } from '../../../core/permissions/perm-keys';
import { FeaturesService } from '../../../core/system/features.service';
import { VisitItem, VisitRow } from '../data-access/visits.models';
import { NO_VISIT_SETTINGS, VisitSettings } from '../../../core/settings/visit-settings';
import { VisitHistoryModal } from '../history/visit-history-modal';
import { CollectSamplesModal } from '../modals/collect-samples-modal';
import { RejectSamplesModal } from '../modals/reject-samples-modal';
import { ResultEntryModal } from '@lab-shared/results';
import { VisitWorkspace } from './visit-workspace';
import { VisitsPage } from '../list/visits-page';
import { VISITS_TODAY_STATE } from '../list/visits-today';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Set before `configure` to render the workspace as a phone draws it. */
const phone = signal(false);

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
      {
        provide: PermissionsService,
        useValue: {
          has: granted,
          hasAny: (keys: readonly string[]) => keys.some(granted),
          hasAll: (keys: readonly string[]) => keys.every(granted),
        },
      },
      { provide: ViewportService, useValue: { isMobile: phone } },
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

/**
 * The actions drawn as BUTTONS, by where they sit: `steps` in the "Visit items"
 * heading (collect, verify all), `toolbar` beside the menu (print, WhatsApp).
 */
function shown(root: Element, area: 'steps' | 'toolbar'): (string | null)[] {
  return Array.from(root.querySelectorAll(`[data-visit-${area}] sa-btn[data-visit-action]`))
    .map((button) => button.getAttribute('data-visit-action'));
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

  it('result entry is the worklist at its OWN address — no redirect to /visits, so the sidebar lights it', async () => {
    const entry = (routes.find((route) => route.path === '' && !!route.children))!.children?.find((route) => route.path === 'results/entry');
    expect(entry?.redirectTo).toBeUndefined();
    expect(await entry!.loadComponent!()).toBe(VisitsPage);
  });

  it('"Today’s visits" puts a list already open on another period back on today — and only it does', async () => {
    configure([{ path: 'visits', component: VisitsPage }]);
    const harness = await RouterTestingHarness.create('/visits');
    const store = harness.routeDebugElement!.injector.get(DataTableProvider) as unknown as ListStore<VisitRow>;
    expect(store.filtered()).toBe(false); // resting on today

    store.setFilter('createdAt', 'range-date', presetRange('last7'));
    store.commitFilters();
    expect(store.filtered()).toBe(true);

    // The sidebar's plain link reuses the page and leaves its filters alone…
    await harness.navigateByUrl('/visits');
    expect(store.filtered()).toBe(true);

    // …the header's button asks for today.
    // What the button sends (`QuickActions.go`): the URL is the same bare `/visits`, so `reload` is what lets it through.
    await TestBed.inject(Router).navigate(['/visits'], { state: { [VISITS_TODAY_STATE]: true }, onSameUrlNavigation: 'reload' });
    await harness.fixture.whenStable();
    expect(harness.routeDebugElement!.injector.get(DataTableProvider)).toBe(store); // the same page, reused
    expect(store.filtered()).toBe(false);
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

    // The next steps over every test, in the "Visit items" heading…
    const root = harness.routeNativeElement!;
    expect(shown(root, 'steps')).toEqual(['collect', 'verifyAll']);
    const steps = root.querySelector('[data-visit-steps]')!.textContent ?? '';
    expect(steps).toContain('lis.visits.collectSamples.action'); // pending — collected for the whole visit
    expect(steps).toContain('lis.visits.workspace.verifyAll');
    // …what goes out as icons beside the menu — one verified, and the same report on WhatsApp…
    expect(shown(root, 'toolbar')).toEqual(['report', 'whatsapp']);
    // …and the rest in the menu, which is an icon named by its tooltip, not a word.
    const menu = await openActions(harness.fixture, root);
    expect(menu.keys).toEqual(['addTests', 'edit', 'labels', 'jobOrder', 'aiExplain', 'history', 'refresh']); // aiExplain: a result is in (2026-12-03)
    expect(root.querySelector('[data-visit-actions]')!.textContent?.trim()).toBe('');
    // The stage tiles are gone: four KPI cards were half a phone's screen.
    expect(root.querySelector('[data-visit-progress]')).toBeNull();
    expect(root.querySelector('sa-kpi')).toBeNull();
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

    const host = fixture.nativeElement as HTMLElement;
    const text = host.textContent ?? '';
    expect(text).not.toContain('lis.results.verify');
    expect(shown(host, 'steps')).toEqual(['collect']);
    expect(shown(host, 'toolbar')).toEqual([]);
    const menu = await openActions(fixture, host);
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

    expect(shown(fixture.nativeElement as HTMLElement, 'toolbar')).toEqual(['report']);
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
    expect(shown(host, 'steps')).toEqual([]);
    expect(shown(host, 'toolbar')).toEqual([]);
    const after = await openActions(fixture, host);
    expect(after.keys).toEqual(['history', 'refresh']);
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

    const host = fixture.nativeElement as HTMLElement;
    const menu = await openActions(fixture, host);
    // Labels, the job order, the history and a fresh read need nothing; everything else names a permission.
    expect(menu.keys).toEqual(['labels', 'jobOrder', 'history', 'refresh']);
    expect(shown(host, 'steps')).toEqual([]);
    expect(shown(host, 'toolbar')).toEqual([]);
  });

  it('a button runs the same work its menu entry did — collect opens the collection dialog', async () => {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    const opened: unknown[] = [];
    TestBed.inject(ModalService).open = ((component: unknown) => {
      opened.push(component);
      return { closed: EMPTY } as never;
    }) as never;

    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', [ITEMS[0]]);
    await fixture.whenStable();
    fixture.detectChanges();

    const host = fixture.nativeElement as HTMLElement;
    host.querySelector<HTMLButtonElement>('[data-visit-steps] [data-visit-action="collect"] button')!.click();
    expect(opened).toEqual([CollectSamplesModal]);
  });
});

/**
 * The open visit, read at a glance: who the patient is to the bench, what is
 * owed, how far the tests have got — and, per test, reopening a signed result.
 */
describe('the open visit, at a glance', () => {
  afterEach(() => phone.set(false));

  async function openVisit(items: VisitItem[], extra: Record<string, unknown> = {}, granted?: (key: string) => boolean) {
    configure([], granted);
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    http.expectOne((req) => req.url.endsWith('/visits/v1')).flush({ ...visit('v1', 'Sara Ali'), ...extra });
    http.expectOne((req) => req.url.endsWith('/visits/v1/items')).flush(items);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  }

  const thirtyYearsAgo = new Date(Date.now() - 30.5 * 365.25 * 86_400_000).toISOString();

  it('says the patient’s age, gender and doctor under the name', async () => {
    const { host } = await openVisit([ITEMS[0]], {
      patient: { _id: 'p-v1', name: 'Sara Ali', code: 'P-1', gender: 'female', dateOfBirth: thirtyYearsAgo },
      doctor: { _id: 'd1', name: 'Dr Hany' },
    });
    const facts = host.querySelector('[data-visit-patient-facts]')!.textContent ?? '';
    expect(facts).toContain('lis.results.context.years');
    expect(facts).toContain('lis.results.context.female');
    expect(facts).toContain('Dr Hany');
  });

  it('a doctor typed before the doctors list still shows, by the name as typed', async () => {
    const { host } = await openVisit([ITEMS[0]], { referringDoctor: { ar: 'د. سامي', en: 'Dr Sami' } });
    expect(host.querySelector('[data-visit-patient-facts]')!.textContent).toMatch(/د\. سامي|Dr Sami/);
    // A typed name has no page to open.
    expect(host.querySelector('[data-visit-doctor-link]')).toBeNull();
  });

  it('shows «ا.د» before a doctor named without a title — shown only, never the name saved', async () => {
    const listed = await openVisit([ITEMS[0]], { doctor: { _id: 'd1', name: 'محمد عبدالله' } });
    expect(listed.host.querySelector('[data-visit-doctor-link]')?.textContent?.trim()).toBe('ا.د محمد عبدالله');
    const typed = await openVisit([ITEMS[0]], { referringDoctor: { ar: 'سامي علي', en: 'سامي علي' } });
    expect(typed.host.querySelector('[data-visit-patient-facts]')!.textContent).toContain('ا.د سامي علي');
  });

  it('names the branch the visit was booked at — populated, or by its id from /init', async () => {
    let view = await openVisit([ITEMS[0]], { branch: { _id: 'b1', name: { ar: 'فرع الشمال', en: 'North' } } });
    expect(view.host.querySelector('[data-visit-branch]')!.textContent).toMatch(/فرع الشمال|North/);

    // A server from before the populate sends the id alone: /init's branches name it.
    configure();
    (TestBed.inject(FeaturesService) as unknown as { initState: { set(value: unknown): void } }).initState.set({
      branches: [{ _id: 'b2', name: { ar: 'فرع الجنوب', en: 'South' }, code: 'S' }],
    });
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    http.expectOne((req) => req.url.endsWith('/visits/v1')).flush({ ...visit('v1', 'Sara Ali'), branch: 'b2' });
    http.expectOne((req) => req.url.endsWith('/visits/v1/items')).flush([ITEMS[0]]);
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-visit-branch]')!.textContent).toMatch(/فرع الجنوب|South/);

    // No branch, or one nothing can name: no line, never a bare id.
    view = await openVisit([ITEMS[0]], { branch: 'b9' });
    expect(view.host.querySelector('[data-visit-branch]')).toBeNull();
  });

  it('puts what reception answered to the clinical questions behind an icon with their number (2026-12-03)', async () => {
    const { host } = await openVisit([ITEMS[0]], {
      clinicalAnswers: [
        { key: 'fasting', value: true, detail: 12 },
        { key: 'anticoagulant', value: false },
      ],
    });
    // Not in the visit's header any more: an icon in its toolbar, with how many answers.
    expect(host.querySelector('[data-visit-clinical]')).toBeNull();
    expect(host.querySelector('[data-visit-toolbar] [data-visit-clinical-open]')).not.toBeNull();
    expect(host.querySelector('[data-visit-clinical-count]')?.textContent?.trim()).toBe('2');

    // A visit that asked nothing shows no icon.
    const none = await openVisit([ITEMS[0]]);
    expect(none.host.querySelector('[data-visit-clinical-open]')).toBeNull();
  });

  it('opens the patient’s page and the doctor’s from their names', async () => {
    const { host } = await openVisit([ITEMS[0]], { doctor: { _id: 'd1', name: 'Dr Hany' } });
    const patient = host.querySelector<HTMLAnchorElement>('[data-visit-patient-link]');
    const doctor = host.querySelector<HTMLAnchorElement>('[data-visit-doctor-link]');
    expect(patient?.getAttribute('href')).toBe('/patients/p-v1');
    expect(patient?.textContent).toContain('Sara Ali');
    expect(doctor?.getAttribute('href')).toBe('/doctors/d1');
    expect(doctor?.textContent).toContain('Dr Hany');
  });

  it('leaves the names as text for a role that may not open those pages', async () => {
    const { host } = await openVisit(
      [ITEMS[0]],
      { doctor: { _id: 'd1', name: 'Dr Hany' } },
      (key) => key !== 'patients:view' && key !== 'doctors:view',
    );
    expect(host.querySelector('[data-visit-patient-link]')).toBeNull();
    expect(host.querySelector('[data-visit-doctor-link]')).toBeNull();
    expect(host.textContent).toContain('Sara Ali');
    expect(host.textContent).toContain('Dr Hany');
  });

  it('says what is still owed — or that it is paid — to whoever handles the money', async () => {
    let view = await openVisit([ITEMS[0]], { invoice: { _id: 'inv', code: 'INV-1', total: 300, remainingAmount: 150 } });
    expect(view.host.querySelector('[data-visit-due]')!.textContent).toContain('lis.visits.workspace.due');

    view = await openVisit([ITEMS[0]], { invoice: { _id: 'inv', code: 'INV-1', total: 300, remainingAmount: 0 } });
    expect(view.host.querySelector('[data-visit-due]')).toBeNull();
    expect(view.host.querySelector('[data-visit-paid]')).not.toBeNull();

    // A role that sees no money is told nothing about it.
    const noMoney = (key: string) => key !== PERM.invoicesView && key !== PERM.paymentsCreate;
    view = await openVisit([ITEMS[0]], { invoice: { _id: 'inv', remainingAmount: 150 } }, noMoney);
    expect(view.host.querySelector('[data-visit-due]')).toBeNull();
    expect(view.host.querySelector('[data-visit-paid]')).toBeNull();
  });

  it('shows how far the tests have got in ONE line: verified of all, and the stages still waiting', async () => {
    const { host } = await openVisit(ITEMS);
    expect(host.querySelector('[data-visit-progress-count]')!.textContent).toContain('lis.visits.workspace.progressLine');
    const waiting = [...host.querySelectorAll('[data-visit-stage]')].map((el) => el.getAttribute('data-visit-stage'));
    expect(waiting).toEqual(['awaitingVerification', 'awaitingResult', 'awaitingSample']);
  });

  it('a verified test offers its amendment — to a role that may also sign results', async () => {
    const { host } = await openVisit(ITEMS);
    const opened: unknown[] = [];
    TestBed.inject(ModalService).open = ((component: unknown) => {
      opened.push(component);
      return { closed: EMPTY } as never;
    }) as never;

    const amend = host.querySelectorAll('[data-row-action="amendVerified"]');
    expect(amend).toHaveLength(1); // only i4 is verified
    amend[0].querySelector('button')!.click();
    expect(opened).toEqual([ResultEntryModal]);

    const cannotSign = await openVisit(ITEMS, {}, (key) => key !== PERM.resultsUpdate);
    expect(cannotSign.host.querySelector('[data-row-action="amendVerified"]')).toBeNull();
  });

  it('on a phone, a test’s secondary actions fold into one menu', async () => {
    phone.set(true);
    const { fixture, host } = await openVisit(ITEMS);
    expect(host.querySelector('sa-btn[data-row-action]')).toBeNull();
    const triggers = host.querySelectorAll('[data-row-actions]');
    expect(triggers).toHaveLength(ITEMS.length);

    // The verified test's (the last row): its amendment and its label.
    triggers[3].closest('.cursor-pointer')!.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    fixture.detectChanges();
    await fixture.whenStable();
    const keys = [...document.querySelectorAll('.cdk-overlay-container [data-row-action]')].map((el) => el.getAttribute('data-row-action'));
    expect(keys).toEqual(['amendVerified', 'label']);
  });

  it('"verify all" warns, in the warning colour, when a critical value is among them', async () => {
    const asked: { messageKey: string; color: string }[] = [];
    const run = async (items: VisitItem[]) => {
      const view = await openVisit(items);
      TestBed.inject(ConfirmService).ask = (async (options: { messageKey: string; color: string }) => {
        asked.push({ messageKey: options.messageKey, color: options.color });
        return false;
      }) as never;
      view.host.querySelector<HTMLButtonElement>('[data-visit-steps] [data-visit-action="verifyAll"] button')!.click();
      await Promise.resolve();
    };

    await run(ITEMS); // i3 carries a critical_low
    const calm = { ...ITEMS[2], _id: 'i5', result: { _id: 'r5', status: 'resulted', items: [{ parameter: 'hgb', value: '13', flag: 'normal' }] } } as VisitItem;
    await run([calm]);

    expect(asked).toEqual([
      { messageKey: 'lis.visits.workspace.verifyAllCritical', color: 'warning' },
      { messageKey: 'lis.visits.workspace.verifyAllMessage', color: 'success' },
    ]);
  });
});

/** Turning a sample away, and what the visit then says; a culture's result in a word. */
describe('rejected samples and cultures on the visit', () => {
  async function openVisit(items: VisitItem[], granted?: (key: string) => boolean) {
    configure([], granted);
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', items);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  }
  const rowOf = (host: HTMLElement, index: number) => host.querySelectorAll('[data-visit-item]')[index];

  it('offers "reject the sample" only on a drawn sample nothing was read from', async () => {
    const { host } = await openVisit(ITEMS);
    const rejectable = [...host.querySelectorAll('[data-visit-item]')].map((row) => !!row.querySelector('[data-row-action="reject"]'));
    // pending · collected · resulted · verified
    expect(rejectable).toEqual([false, true, false, false]);
  });

  it('opens the rejection dialog on that test', async () => {
    const { host } = await openVisit(ITEMS);
    const opened: unknown[] = [];
    TestBed.inject(ModalService).open = ((component: unknown, config: { data: { item: VisitItem } }) => {
      opened.push([component, config.data.item._id]);
      return { closed: EMPTY } as never;
    }) as never;
    rowOf(host, 1).querySelector<HTMLButtonElement>('[data-row-action="reject"] button')!.click();
    expect(opened).toEqual([[RejectSamplesModal, 'i2']]);
  });

  it('is not offered to a role that may not change the visit', async () => {
    const { host } = await openVisit(ITEMS, (key) => key !== PERM.visitsUpdate);
    expect(host.querySelector('[data-row-action="reject"]')).toBeNull();
  });

  it('a test whose sample was turned away says so, and why, while it waits to be drawn again', async () => {
    const rejected = {
      ...ITEMS[0],
      rejections: [{ reason: 'hemolyzed', note: 'grossly', rejectedAt: '2026-11-11T08:00:00Z', rejectedBy: { _id: 'u', username: 'nurse' } }],
    } as VisitItem;
    const { host } = await openVisit([rejected, ITEMS[1]]);
    const badge = rowOf(host, 0).querySelector('[data-recollect]');
    expect(badge?.textContent).toContain('lis.visits.rejectSamples.badge');
    // Drawn again: no longer waiting, so no longer marked.
    expect(rowOf(host, 1).querySelector('[data-recollect]')).toBeNull();
  });

  it('a culture says what grew in its row — the organisms, or that nothing did', async () => {
    const culture = (growth: string, isolates: unknown[] = []) =>
      ({ ...ITEMS[3], _id: `c-${growth}`, result: { _id: 'r', status: 'verified', items: [], culture: { growth, isolates } } }) as unknown as VisitItem;
    const { host } = await openVisit([
      culture('growth', [{ organism: { name: 'Escherichia coli' }, antibiotics: [] }, { organism: { name: 'Enterococcus faecalis' }, antibiotics: [] }]),
      culture('no_growth'),
    ]);
    expect(rowOf(host, 0).querySelector('[data-culture-summary]')!.textContent).toContain('Escherichia coli · Enterococcus faecalis');
    expect(rowOf(host, 1).querySelector('[data-culture-summary]')!.textContent).toContain('lis.culture.growth.no_growth');
  });
});

/**
 * The laboratory's visit settings (the owner, 2026-12-02): the steps it skips,
 * what goes out before approval — and the visit's history, one press away.
 */
describe('a laboratory’s visit settings in the workspace', () => {
  async function render(items: VisitItem[], settings: Partial<VisitSettings>) {
    configure();
    const fixture = TestBed.createComponent(VisitWorkspace);
    const http = TestBed.inject(HttpTestingController);
    fixture.componentRef.setInput('visitId', 'v1');
    fixture.detectChanges();
    answer(http, 'v1', 'Sara Ali', items);
    await fixture.whenStable();
    fixture.detectChanges();
    for (const request of http.match((req) => req.url.endsWith('/visit-settings'))) {
      request.flush({ ...NO_VISIT_SETTINGS, ...settings });
    }
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, host: fixture.nativeElement as HTMLElement };
  }

  it('every switch off: the steps as they always were', async () => {
    const { host } = await render(ITEMS, {});
    expect(shown(host, 'steps')).toEqual(['collect', 'verifyAll']);
    expect(host.textContent).toContain('lis.results.verify');
    // The pending test takes no result before its sample.
    const pending = host.querySelectorAll('[data-visit-item]')[0];
    expect(pending.textContent).not.toContain('lis.results.enter');
  });

  it('no «collect» and no «approve»: neither button on a visit the save collected', async () => {
    const { host } = await render(ITEMS.slice(1), { hideCollect: true, hideApprove: true });
    expect(shown(host, 'steps')).toEqual([]);
    expect(host.textContent).not.toContain('lis.results.verify');
  });

  it('no «collect»: what the save left waiting is collected with the button, and a test from before the switch takes its result', async () => {
    // A pending test with no mark: a visit saved before the switch, or a sample turned away.
    const { host } = await render(ITEMS, { hideCollect: true, hideApprove: true });
    expect(shown(host, 'steps')).toEqual(['collect']);
    const pending = host.querySelectorAll('[data-visit-item]')[0];
    expect(pending.textContent).toContain('lis.results.enter');
    expect(pending.querySelector('[data-collect-later]')).toBeNull();
  });

  it('a test held for later (the owner, 2026-12-02): marked, collected with the button, and no result before its sample', async () => {
    const held = { ...ITEMS[0], collectLater: true } as VisitItem;
    const { host } = await render([held, ...ITEMS.slice(1)], { hideCollect: true, hideApprove: true });
    expect(shown(host, 'steps')).toEqual(['collect']);
    const row = host.querySelectorAll('[data-visit-item]')[0];
    expect(row.querySelector('[data-collect-later]')?.textContent).toContain('lis.visits.collectLater.badge');
    expect(row.textContent).not.toContain('lis.results.enter');
    // Even where results may come before collection: there is no tube to read.
    const before = await render([held], { resultsBeforeCollection: true });
    expect(before.host.querySelectorAll('[data-visit-item]')[0].textContent).not.toContain('lis.results.enter');
  });

  it('results before collection: the pending test takes its result, and collecting stays', async () => {
    const { host } = await render(ITEMS, { resultsBeforeCollection: true });
    expect(shown(host, 'steps')).toEqual(['collect', 'verifyAll']);
    expect(host.querySelectorAll('[data-visit-item]')[0].textContent).toContain('lis.results.enter');
  });

  it('prints and sends what is entered before approval only where allowed', async () => {
    const entered = [ITEMS[2]];
    expect(shown((await render(entered, {})).host, 'toolbar')).toEqual([]);
    expect(shown((await render(entered, { printBeforeApproval: true })).host, 'toolbar')).toEqual(['report']);
    expect(shown((await render(entered, { printBeforeApproval: true, whatsappBeforeApproval: true })).host, 'toolbar')).toEqual([
      'report',
      'whatsapp',
    ]);
  });

  it('opens the visit’s history from the menu', async () => {
    const { fixture, host } = await render(ITEMS, {});
    const opened: unknown[] = [];
    TestBed.inject(ModalService).open = ((component: unknown) => {
      opened.push(component);
      return { closed: EMPTY } as never;
    }) as never;
    const menu = await openActions(fixture, host);
    menu.choose('history');
    expect(opened).toEqual([VisitHistoryModal]);
  });
});
