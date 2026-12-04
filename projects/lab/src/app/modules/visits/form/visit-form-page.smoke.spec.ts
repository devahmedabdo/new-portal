import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { provideRouter, Router, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { dateOfBirthFor, isoDay } from '@lab-shared/reports';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { ConfirmService } from '@space/ui-modal';
import { Observable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes as appRoutes } from '../../../app.routes';
import { AgeFields } from '../../../shared/age-fields/age-fields';
import { NO_VISIT_SETTINGS } from '../../../core/settings/visit-settings';
import { VisitItem } from '../data-access/visits.models';
import { TestPicker } from '../test-picker/test-picker';
import { VisitFormPage } from './visit-form-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Where a save lands — the visits workspace — without rendering it. */
@Component({ template: '' })
class VisitsStub {}

const routes: Routes = [
  { path: 'visits/new', component: VisitFormPage },
  { path: 'visits/:id/edit', component: VisitFormPage },
  { path: 'visits', component: VisitsStub },
];

function configure(): void {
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
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
    ] as never[],
  });
}

async function settle(harness: RouterTestingHarness): Promise<void> {
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
}

type Page = {
  form: {
    get(path: string): { setValue(value: unknown, options?: object): void; value: unknown; disabled: boolean } | null;
  };
  store: { save(): void };
};

const test = { _id: 't1', name: 'CBC', code: 'CBC', sampleType: 'blood', turnaroundTime: 4 };

/** A new visit with a patient and a test filled in — model only, so no picker fetches. */
async function newVisit() {
  configure();
  const harness = await RouterTestingHarness.create('/visits/new');
  const page = harness.routeDebugElement?.componentInstance as Page;
  page.form.get('patientSearch')?.setValue({ _id: 'p1', label: 'Sara Ali' }, { emitModelToViewChange: false });
  page.form.get('tests')?.setValue(['t1', 't2'], { emitModelToViewChange: false });
  return { harness, page, host: harness.routeNativeElement as HTMLElement };
}

function postedBody(): Record<string, unknown> {
  const request = TestBed.inject(HttpTestingController).expectOne(
    (req) => req.method === 'POST' && req.url.endsWith('/visits'),
  );
  return request.request.body as Record<string, unknown>;
}

/**
 * The screen's own name. It is the route that says whether this is the new
 * visit or an existing one — `<app-page-head>` renders it from the LAYOUT, so
 * it is not in the page's own DOM and the harness cannot see it.
 */
function titleKeyOf(path: string): string | undefined {
  const route = ((appRoutes.find((route) => route.path === '' && !!route.children))!.children ?? []).find((child) => child.path === path);
  const crumbs = route?.data?.['pageHead']?.crumbs as { labelKey?: string }[] | undefined;
  return crumbs?.[crumbs.length - 1]?.labelKey;
}

/**
 * The visit form as a page: new and edit. Rendered, because a template mistake
 * compiles and leaves a blank page — and driven through a save each way.
 */
describe('the visit form page', () => {
  it('is reached by its own URL, ahead of the old `/visits/:id` redirect', () => {
    const shell = (appRoutes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    const at = (path: string) => shell.findIndex((route) => route.path === path);
    expect(at('visits/new')).toBeGreaterThanOrEqual(0);
    expect(at('visits/:id/edit')).toBeGreaterThanOrEqual(0);
    expect(at('visits/new')).toBeLessThan(at('visits/:id'));
    expect(at('visits/:id/edit')).toBeLessThan(at('visits/:id'));
  });

  it('names itself from the route, differently for a new visit and an existing one', () => {
    expect(titleKeyOf('visits/new')).toBe('lis.visits.add');
    expect(titleKeyOf('visits/:id/edit')).toBe('lis.visits.edit');
  });

  it('opens a new visit with the patient, test and doctor fields, and a patient a link names', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/new?patient=p1');
    const host = harness.routeNativeElement as HTMLElement;
    // One patient field that suggests from the list — no "existing / new" buttons.
    expect(host.querySelector('sa-autocomplete[data-visit-patient-search] input')).not.toBeNull();
    expect(host.textContent).not.toContain('lis.visits.existingPatient');
    // Tests are picked in the test picker, not a dropdown.
    expect(host.querySelector('app-test-picker [data-test-picker]')).not.toBeNull();
    // The doctor is one field that suggests from the list.
    expect(host.querySelector('sa-autocomplete[data-visit-doctor] input')).not.toBeNull();

    const page = harness.routeDebugElement?.componentInstance as Page;
    expect(page.form.get('patient')?.value).toBe('p1');
  });

  it('creates the visit and opens it in the workspace', async () => {
    const { harness, page } = await newVisit();
    page.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/visits'),
    );
    expect(request.request.body).toMatchObject({ patient: 'p1', tests: ['t1', 't2'], priority: 'normal' });
    // No doctor typed, none sent.
    expect(request.request.body).not.toHaveProperty('doctor');
    request.flush({ _id: 'v9', code: 'V-0009', status: 'pending', priority: 'normal' });
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/visits?selected=v9');
  });

  it('sends no held test where nothing was held — how every save before it went', async () => {
    const { page } = await newVisit();
    page.store.save();
    expect(postedBody()).not.toHaveProperty('collectLater');
  });

  it('offers «not drawn» on picked tests only where the laboratory collects on save, and sends what was held', async () => {
    const { harness, page, host } = await newVisit();
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/visit-settings'))) {
      request.flush({ ...NO_VISIT_SETTINGS, hideCollect: true });
    }
    await settle(harness);
    // The picker is handed the control: each picked test can be held.
    const picker = harness.fixture.debugElement.query(By.directive(TestPicker)).componentInstance as TestPicker;
    expect(picker.later()).not.toBeNull();
    expect(host.querySelector('app-test-picker')).not.toBeNull();

    // Held: the lipid profile (t2). A held id that is not among the tests is never sent.
    page.form.get('collectLater')?.setValue(['t2', 't9']);
    page.store.save();
    expect(postedBody()).toMatchObject({ tests: ['t1', 't2'], collectLater: ['t2'] });
  });

  it('sends a doctor picked from the list as his id', async () => {
    const { page } = await newVisit();
    page.form.get('doctor')?.setValue({ _id: 'd1', label: 'Dr. Ahmed Ali' });
    page.store.save();
    expect(postedBody()['doctor']).toBe('d1');
  });

  it('sends a typed doctor as a name, for the server to match or add', async () => {
    const { page } = await newVisit();
    page.form.get('doctor')?.setValue({ _id: null, label: '  Dr. New Name ' });
    page.store.save();
    expect(postedBody()['doctor']).toEqual({ name: 'Dr. New Name' });
  });

  it('asks for the trimester during a pregnancy, instead of the cycle phase and menopause', async () => {
    const { harness, page, host } = await newVisit();
    await settle(harness);
    expect(host.querySelector('[data-visit-trimester]')).toBeNull();
    expect(host.querySelector('[data-visit-cycle]')).not.toBeNull();

    page.form.get('cyclePhase')?.setValue('luteal');
    page.form.get('pregnant')?.setValue(true);
    await settle(harness);

    expect(host.querySelector('[data-visit-trimester]')).not.toBeNull();
    expect(host.querySelector('[data-visit-cycle]')).toBeNull();
    expect(host.querySelector('[data-visit-menopause]')).toBeNull();
    expect(page.form.get('cyclePhase')?.value).toBe('');

    page.form.get('pregnancyTrimester')?.setValue(2, { emitModelToViewChange: false });
    page.store.save();
    const body = postedBody();
    expect(body).toMatchObject({ pregnant: true, pregnancyTrimester: 2 });
    expect(body).not.toHaveProperty('cyclePhase');
    expect(body).not.toHaveProperty('pregnancyWeeks');
  });

  it('asks nothing female of a male patient, and clears what was set', async () => {
    const { harness, page, host } = await newVisit();
    page.form.get('patientSearch')?.setValue({ _id: null, label: 'Mona Adel' });
    page.form.get('pregnant')?.setValue(true);
    await settle(harness);
    expect(host.querySelector('[data-sample-context]')).not.toBeNull();

    page.form.get('newPatient.gender')?.setValue('male');
    await settle(harness);

    expect(host.querySelector('[data-sample-context]')).toBeNull();
    expect(page.form.get('pregnant')?.value).toBe(false);
  });

  it('offers the priority and a new patient’s sex as full-width buttons, not dropdowns', async () => {
    const { harness, page, host } = await newVisit();
    page.form.get('patientSearch')?.setValue({ _id: null, label: 'Mona Adel' });
    await settle(harness);

    for (const [field, count] of [['[data-visit-priority]', 3], ['[data-visit-gender]', 2]] as const) {
      const row = host.querySelector<HTMLElement>(field)!;
      expect(row.tagName.toLowerCase(), field).toBe('status-changer');
      expect(row.classList, field).toContain('sm:col-span-2');
      expect(row.querySelectorAll('button'), field).toHaveLength(count);
    }

    // A press is the value.
    const female = [...host.querySelectorAll<HTMLButtonElement>('[data-visit-gender] button')].find((button) =>
      button.textContent?.includes('lis.gender.female'),
    )!;
    female.click();
    await settle(harness);
    expect(page.form.get('newPatient.gender')?.value).toBe('female');
  });

  it('registers a new patient from a typed age, sending the date of birth it stands for', async () => {
    const { harness, page, host } = await newVisit();
    page.form.get('patientSearch')?.setValue({ _id: null, label: 'Mona Adel' });
    await settle(harness);
    expect(host.querySelectorAll('app-age-fields [data-age-fields] sa-control').length).toBe(3);
    expect(host.querySelector('app-age-fields sa-datepicker')).not.toBeNull();

    const ages = harness.routeDebugElement?.query(By.directive(AgeFields)).componentInstance as unknown as {
      age: { setValue(value: unknown): void };
    };
    page.form.get('newPatient.gender')?.setValue('female');
    ages.age.setValue({ years: '30', months: '', days: '' });
    page.store.save();

    // The date the age stands for — no age travels, and blank optionals stay out.
    expect(postedBody()['patient']).toEqual({
      name: 'Mona Adel',
      gender: 'female',
      dateOfBirth: isoDay(dateOfBirthFor({ years: 30 })!),
    });
  });

  it('names the patient a link opened the form for, with code, phone and sex under the field', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/new?patient=p1');
    TestBed.inject(HttpTestingController)
      .expectOne((req) => req.method === 'GET' && req.url.endsWith('/patients/p1'))
      .flush({ _id: 'p1', name: 'Sara Ali', code: 'P-0007', phone: '01012345678', gender: 'female', dateOfBirth: '1990-05-14' });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    const page = harness.routeDebugElement?.componentInstance as Page;
    expect(host.querySelector<HTMLInputElement>('[data-visit-patient-search] input')?.value).toBe('Sara Ali');
    const picked = host.querySelector('[data-visit-patient-picked]')?.textContent ?? '';
    expect(picked).toContain('P-0007');
    expect(picked).toContain('01012345678');
    expect(picked).toContain('lis.gender.female');
    expect(page.form.get('patient')?.value).toBe('p1');
    expect(host.querySelector('[data-visit-patient-new]')).toBeNull();
  });

  it('takes a name nobody has as a NEW patient, its fields opened under the field with the name in', async () => {
    const { harness, page, host } = await newVisit();
    expect(host.querySelector('[data-visit-gender]')).toBeNull();

    page.form.get('patientSearch')?.setValue({ _id: null, label: '  Mona Adel ' });
    await settle(harness);
    expect(host.querySelector('[data-visit-patient-new]')).not.toBeNull();
    expect(host.querySelector('[data-visit-gender]')).not.toBeNull();
    expect(page.form.get('newPatient.name')?.value).toBe('Mona Adel');
    expect(page.form.get('patient')?.value).toBeNull();

    // Emptied: neither a patient nor a new one, and the new fields close.
    page.form.get('patientSearch')?.setValue(null);
    await settle(harness);
    expect(host.querySelector('[data-visit-gender]')).toBeNull();
  });

  it('names a registered patient with the same name or phone under a new one, and uses them on a click', async () => {
    const { harness, page, host } = await newVisit();
    page.form.get('patientSearch')?.setValue({ _id: null, label: 'احمد محمد' });
    page.form.get('newPatient.phone')?.setValue('010 1234 5678');
    await new Promise((resolve) => setTimeout(resolve, 450));

    const http = TestBed.inject(HttpTestingController);
    const sameName = { _id: 'p9', label: 'أحمد محمد', code: 'P-0009', phone: '01099999999' };
    const samePhone = { _id: 'p8', label: 'Mona Ali', code: 'P-0008', phone: '01012345678' };
    for (const request of http.match((req) => req.url.includes('/patients/lookup'))) {
      request.flush(request.request.urlWithParams.includes('012345678') ? [samePhone] : [sameName, { _id: 'p5', label: 'Someone else' }]);
    }
    await settle(harness);

    const listed = [...host.querySelectorAll('[data-visit-duplicate]')].map((row) => row.getAttribute('data-visit-duplicate'));
    expect(listed.sort()).toEqual(['p8', 'p9']);
    const nine = host.querySelector('[data-visit-duplicate="p9"]')!;
    expect(nine.textContent).toContain('lis.visits.duplicates.byName');
    expect(host.querySelector('[data-visit-duplicate="p8"]')!.textContent).toContain('lis.visits.duplicates.byPhone');

    // "Same person": the registered patient, not a new one.
    nine.querySelector<HTMLButtonElement>('[data-visit-use-patient] button')!.click();
    await settle(harness);
    expect(page.form.get('patient')?.value).toBe('p9');
    expect(host.querySelector('[data-visit-duplicates]')).toBeNull();
    expect(host.querySelector('[data-visit-gender]')).toBeNull();
    expect(host.querySelector('[data-visit-patient-picked]')?.textContent).toContain('P-0009');
  });

  it('edits only what a visit may change, locks the sample context once a result exists, and offers to remove a pending test', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);

    const items: VisitItem[] = [
      { _id: 'i1', visit: 'v1', test, status: 'resulted', price: 65, result: { status: 'resulted' } },
      { _id: 'i2', visit: 'v1', test: { ...test, _id: 't2', name: 'ESR', code: 'ESR' }, status: 'pending', price: 30 },
    ] as VisitItem[];
    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'in_progress',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
        pregnant: true,
        pregnancyTrimester: 2,
        doctor: { _id: 'd1', name: 'Dr. Mohamed' },
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush(items);
    }
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    // The heading is the layout's; what the page itself says is the record.
    expect(host.textContent).toContain('V-0001');
    expect(host.querySelector('[data-visit-patient]')?.textContent).toContain('Sara Ali');
    expect(host.querySelector('[data-visit-items]')?.textContent).toContain('CBC');
    // No patient or test pickers on an existing visit.
    expect(host.querySelector('[data-visit-patient-search]')).toBeNull();
    expect(host.querySelector('[data-context-locked]')).not.toBeNull();
    // Only the test nothing has been done with can come off.
    expect(host.querySelectorAll('[data-remove-test]').length).toBe(1);

    const page = harness.routeDebugElement?.componentInstance as Page;
    expect(page.form.get('pregnant')?.disabled).toBe(true);
    expect(page.form.get('doctor')?.value).toEqual({ _id: 'd1', label: 'Dr. Mohamed' });

    page.form.get('priority')?.setValue('urgent', { emitModelToViewChange: false });
    page.store.save();

    const patch = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/visits/v1'));
    const body = patch.request.body as Record<string, unknown>;
    expect(body['priority']).toBe('urgent');
    // The doctor did not change, so it is not sent back.
    for (const fixed of ['patient', 'tests', 'priceList', 'insuranceCompany', 'branch', 'pregnant', 'pregnancyTrimester', 'doctor']) {
      expect(body).not.toHaveProperty(fixed);
    }
    patch.flush({ _id: 'v1', code: 'V-0001', status: 'in_progress', priority: 'urgent' });
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/visits?selected=v1');
  });
});

/**
 * What the visit costs, on the form.
 *
 * Reception could not see a price until the visit was saved: the price list and
 * the insurance company were two fields with no visible effect, and "how much?"
 * was answered out of the catalogue by hand. The figures are the SERVER's — a
 * quote before the visit exists, the invoice once it does — because a total
 * computed on the screen is the one people believe and the one that drifts.
 */
describe('the price on the visit form', () => {
  const QUOTE = {
    priceList: 'pl1',
    items: [
      { test: { _id: 't1', name: { ar: 'صورة دم كاملة', en: 'CBC' }, code: 'CBC' }, price: 250 },
      { test: { _id: 't2', name: { ar: 'سرعة ترسيب', en: 'ESR' }, code: 'ESR' }, price: 70 },
    ],
    subtotal: 320,
    insuranceCoverage: 192,
    patientShare: 128,
  };

  /**
   * The quote is debounced, so the wait is a real one: Angular's `whenStable`
   * never settles under vitest's fake timers, and the whole harness hangs.
   */
  const debounced = () => new Promise((resolve) => setTimeout(resolve, 400));
  const quotesAsked = () =>
    TestBed.inject(HttpTestingController).match(
      (req) => req.method === 'POST' && req.url.endsWith('/visits/quote'),
    );

  it('opens the account card with the price list — "default" while empty — then the insurance company', async () => {
    const { harness, host } = await newVisit();
    await settle(harness);
    const account = host.querySelector('[data-visit-billing]')!;
    const pricing = account.querySelector('[data-billing-pricing]')!;
    expect(pricing).not.toBeNull();
    // First in the card, ahead of the discount and the payments.
    expect(account.querySelector('[data-billing-pricing], [data-billing-discount], [data-billing-payments]')).toBe(pricing);
    const fields = [...pricing.querySelectorAll('sa-select')].map((el) =>
      el.hasAttribute('data-billing-price-list') ? 'priceList' : el.hasAttribute('data-billing-insurance') ? 'insurance' : '?',
    );
    expect(fields).toEqual(['priceList', 'insurance']);
    expect(pricing.querySelector('[data-billing-price-list]')!.textContent).toContain('lis.priceLists.default');
    // And no longer on the order card, which keeps the branch.
    expect(host.querySelectorAll('sa-select[api="price-lists"]')).toHaveLength(1);
    expect(host.querySelectorAll('sa-select[api="insurance-companies"]')).toHaveLength(1);
  });

  it('quotes the basket on the server and shows what the patient pays', async () => {
    const { harness, page, host } = await newVisit();
    // One quote per settled change, so a basket being filled does not ask for
    // one per click.
    await debounced();
    await settle(harness);

    const quotes = quotesAsked();
    expect(quotes).toHaveLength(1);
    expect(quotes[0].request.body).toMatchObject({ tests: ['t1', 't2'] });
    quotes[0].flush(QUOTE);
    await settle(harness);

    const panel = host.querySelector('[data-visit-quote]')!;
    expect(panel).not.toBeNull();
    // Each test with its own price, then the figures.
    expect(panel.textContent).toContain('صورة دم كاملة');
    expect(host.querySelector('[data-quote-subtotal]')?.textContent).toContain('320');
    expect(host.querySelector('[data-quote-share]')?.textContent).toContain('128');

    // A changed insurer re-quotes rather than keeping the figure it showed.
    page.form.get('insuranceCompany')?.setValue('ins1', { emitModelToViewChange: false });
    await debounced();
    await settle(harness);
    const reQuote = quotesAsked();
    expect(reQuote).toHaveLength(1);
    expect(reQuote[0].request.body).toMatchObject({ insuranceCompany: 'ins1' });
  });

  /*
   * With tax on, a discount lowers the value each line is TAXED on, so what the
   * patient owes after one is not "share minus discount" — the panel used to
   * subtract, and was out by the tax on the discount. The discount now goes to
   * the server and the panel shows its answer. Figures as the backend's own
   * quote spec pins them: 330 of tests, the CBC at 14%, 50% insured, 33 off.
   */
  const TAXED = {
    ...QUOTE,
    taxMode: 'exclusive',
    subtotal: 330,
    discountAmount: 33,
    netAmount: 297,
    taxAmount: 31.5,
    total: 328.5,
    insuranceCoverage: 182.5,
    patientShare: 146,
  };

  it('quotes the discount typed on the account panel, and shows what the server says is owed', async () => {
    const { harness, page, host } = await newVisit();
    await debounced();
    await settle(harness);
    for (const request of quotesAsked()) request.flush(QUOTE);
    await settle(harness);

    page.form.get('billing.discountType')?.setValue('fixed', { emitModelToViewChange: false });
    page.form.get('billing.discountValue')?.setValue(33, { emitModelToViewChange: false });
    await debounced();
    await settle(harness);

    const quotes = quotesAsked();
    expect(quotes).toHaveLength(1);
    expect(quotes[0].request.body).toMatchObject({ tests: ['t1', 't2'], discountType: 'fixed', discountValue: 33 });
    quotes[0].flush(TAXED);
    await settle(harness);

    expect(host.querySelector('[data-quote-tax]')?.textContent).toContain('31.5');
    expect(host.querySelector('[data-quote-total]')?.textContent).toContain('328.5');
    expect(host.querySelector('[data-quote-share]')?.textContent).toContain('146');
    // The account panel owes the SERVER's figure — not 330 − 33 − 182.5 = 114.5.
    expect(host.querySelector('[data-billing-share]')?.textContent).toContain('146');
    expect(host.querySelector('[data-billing-tax]')?.textContent).toContain('31.5');
  });

  it('prices a discount typed on an existing visit against its invoice, without writing it', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'pending',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush([{ _id: 'i1', visit: 'v1', test, status: 'pending', price: 330 }] as VisitItem[]);
    }
    await settle(harness);
    for (const request of http.match((req) => req.method === 'GET' && req.url.includes('/invoices'))) {
      request.flush({
        data: [
          {
            _id: 'inv1',
            visit: 'v1',
            status: 'issued',
            taxMode: 'exclusive',
            subtotal: 330,
            discountAmount: 0,
            netAmount: 330,
            taxAmount: 35,
            total: 365,
            insuranceCoverage: 182.5,
            patientShare: 182.5,
            paidAmount: 0,
            remainingAmount: 182.5,
          },
        ],
        pagination: { page: 1, per: 20, total: 1 },
      });
    }
    for (const request of http.match((req) => req.url.includes('/payments'))) {
      request.flush({ data: [], pagination: { page: 1, per: 20, total: 0 } });
    }
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    // No discount typed: the invoice's own figures, tax included.
    expect(host.querySelector('[data-visit-tax]')?.textContent).toContain('35');
    expect(host.querySelector('[data-billing-share]')?.textContent).toContain('182.5');

    const page = harness.routeDebugElement?.componentInstance as Page;
    page.form.get('billing.discountValue')?.setValue(33, { emitModelToViewChange: false });
    await debounced();
    await settle(harness);

    const preview = http.expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/invoices/inv1/discount/preview'),
    );
    expect(preview.request.body).toEqual({ discountType: 'fixed', discountValue: 33 });
    preview.flush({ ...TAXED, paidAmount: 0, remainingAmount: 146, status: 'issued' });
    await settle(harness);

    expect(host.querySelector('[data-billing-share]')?.textContent).toContain('146');
    // A preview, not the discount: nothing is written until the save.
    http.expectNone((req) => req.method === 'PATCH' && req.url.includes('/discount'));
  });

  it('shows the invoice figures on a visit that exists, and the trimester as buttons', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'in_progress',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
        pregnant: true,
        pregnancyTrimester: 2,
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush([
        { _id: 'i1', visit: 'v1', test, status: 'pending', price: 250 },
        { _id: 'i2', visit: 'v1', test: { ...test, _id: 't2', name: 'ESR', code: 'ESR' }, status: 'pending', price: 70 },
      ] as VisitItem[]);
    }
    await settle(harness);

    // The invoice is looked up by the visit; it is what knows about a discount
    // and about what has been paid.
    for (const request of http.match((req) => req.method === 'GET' && req.url.includes('/invoices'))) {
      request.flush({
        data: [
          {
            _id: 'inv1',
            visit: 'v1',
            status: 'partially_paid',
            subtotal: 320,
            discountAmount: 20,
            insuranceCoverage: 100,
            patientShare: 200,
            total: 300,
            paidAmount: 50,
            remainingAmount: 150,
          },
        ],
        pagination: { page: 1, per: 20, total: 1 },
      });
    }
    await settle(harness);

    // And what was paid against that invoice, looked up by it.
    const payments = http.match((req) => req.method === 'GET' && req.url.includes('/payments'));
    expect(payments.length).toBeGreaterThan(0);
    expect(payments[0].request.urlWithParams).toContain('inv1');
    for (const request of payments) {
      request.flush({
        data: [{ _id: 'pay1', invoice: 'inv1', amount: 50, method: 'cash', reference: 'R-7', createdAt: '2026-09-20T10:00:00.000Z' }],
        pagination: { page: 1, per: 20, total: 1 },
      });
    }
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('[data-visit-items-total]')?.textContent).toContain('320');
    expect(host.querySelector('[data-visit-patient-share]')?.textContent).toContain('200');
    const paid = host.querySelectorAll('[data-visit-payment]');
    expect(paid).toHaveLength(1);
    expect(paid[0].textContent).toContain('R-7');
    expect(paid[0].textContent).toContain('50');

    // Three buttons across the row, not a dropdown — and the one the visit is in.
    const trimester = host.querySelector('[data-visit-trimester]')!;
    expect(trimester.tagName.toLowerCase()).toBe('status-changer');
    const buttons = [...trimester.querySelectorAll('button')];
    expect(buttons).toHaveLength(3);
    expect(buttons.filter((button) => button.getAttribute('aria-pressed') === 'true')).toHaveLength(1);
  });
});

/**
 * Correcting the sample context of a visit that already has results.
 *
 * `PATCH /visits/:id` refuses it — the flags on those results came from the old
 * context — so the screen offers the correction instead of the dead end it used
 * to show, and sends it to the endpoint that re-judges them. The switch is what
 * unlocks the fields, so the consequence is read before they are touched.
 */
describe('the sample context of a visit with results', () => {
  async function openLocked() {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'in_progress',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
        pregnant: false,
        cyclePhase: 'follicular',
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush([
        { _id: 'i1', visit: 'v1', test, status: 'resulted', price: 65, result: { status: 'resulted' } },
      ] as VisitItem[]);
    }
    await settle(harness);
    return {
      harness,
      http,
      page: harness.routeDebugElement?.componentInstance as Page,
      host: harness.routeNativeElement as HTMLElement,
    };
  }

  it('locks the fields until the correction is asked for', async () => {
    const { harness, host, page } = await openLocked();

    expect(host.querySelector('[data-context-locked]')).not.toBeNull();
    expect(page.form.get('cyclePhase')?.disabled).toBe(true);

    const toggle = host.querySelector<HTMLInputElement>('[data-allow-rejudge] input')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(harness);

    expect(page.form.get('cyclePhase')?.disabled).toBe(false);
  });

  it('sends the correction to the re-judging endpoint, then saves the rest', async () => {
    const { harness, http, host, page } = await openLocked();

    const toggle = host.querySelector<HTMLInputElement>('[data-allow-rejudge] input')!;
    toggle.checked = true;
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(harness);

    page.form.get('cyclePhase')?.setValue('luteal', { emitModelToViewChange: false });
    page.store.save();

    const context = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.endsWith('/results/visits/v1/sample-context'),
    );
    expect(context.request.body).toMatchObject({ pregnant: false, cyclePhase: 'luteal' });
    context.flush({ visit: { _id: 'v1' }, rejudged: 3 });
    await settle(harness);

    // Only then the ordinary save — and without the context, which the visit
    // endpoint would refuse.
    const visit = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/visits/v1'));
    expect(visit.request.body).not.toHaveProperty('cyclePhase');
    visit.flush({ _id: 'v1', code: 'V-0001', status: 'in_progress', priority: 'normal' });
    await settle(harness);
  });

  it('leaves the context out of an ordinary save', async () => {
    const { harness, http, page } = await openLocked();

    page.form.get('priority')?.setValue('urgent', { emitModelToViewChange: false });
    page.store.save();

    http.expectNone((req) => req.url.includes('/sample-context'));
    const visit = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/visits/v1'));
    for (const field of ['pregnant', 'cyclePhase', 'menopausalStatus', 'pregnancyTrimester']) {
      expect(visit.request.body).not.toHaveProperty(field);
    }
    visit.flush({ _id: 'v1', code: 'V-0001', status: 'in_progress', priority: 'urgent' });
    await settle(harness);
  });
});

/**
 * The account on a new visit: the discount and what the patient paid are typed
 * with the visit and applied to its invoice once it exists — discount first,
 * then each payment line.
 */
describe('the account on a new visit', () => {
  // As the visit repository really answers: the invoice POPULATED, not an id.
  const INVOICE = { _id: 'inv9', code: 'INV-00009', status: 'issued', total: 320, remainingAmount: 320 };

  type BillingPage = Page & {
    addPaymentLine(): void;
    form: Page['form'] & { get(path: string): { setValue(v: unknown): void; hasError?(e: string): boolean } | null };
  };

  it('saves the visit, then applies the discount, then records each payment line in order', async () => {
    const { harness, page } = await newVisit();
    const p = page as BillingPage;
    p.form.get('billing.discountType')!.setValue('fixed');
    p.form.get('billing.discountValue')!.setValue(20);
    p.form.get('billing.payments.0.amount')!.setValue(100);
    p.addPaymentLine();
    p.form.get('billing.payments.1.amount')!.setValue(50);
    p.form.get('billing.payments.1.method')!.setValue('card');
    p.form.get('billing.payments.1.reference')!.setValue('TXN-1');
    page.store.save();

    const http = TestBed.inject(HttpTestingController);
    const create = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/visits'));
    // The account is not part of the visit.
    expect(create.request.body).not.toHaveProperty('billing');
    create.flush({ _id: 'v9', code: 'V-0009', status: 'pending', priority: 'normal', invoice: INVOICE });
    await settle(harness);

    const discount = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/invoices/inv9/discount'));
    expect(discount.request.body).toEqual({ discountType: 'fixed', discountValue: 20 });
    // Nothing is paid before the discount has changed what is owed.
    expect(http.match((req) => req.method === 'POST' && req.url.endsWith('/payments'))).toHaveLength(0);
    discount.flush({ _id: 'inv9' });
    await settle(harness);

    const first = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/payments'));
    // No reference typed: left OUT — the server refuses a null one with a 422.
    expect(first.request.body).toEqual({ invoice: 'inv9', amount: 100, method: 'cash' });
    first.flush({ _id: 'pay1' });
    await settle(harness);
    const second = http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/payments'));
    expect(second.request.body).toEqual({ invoice: 'inv9', amount: 50, method: 'card', reference: 'TXN-1' });
    second.flush({ _id: 'pay2' });
    await settle(harness);

    expect(TestBed.inject(Router).url).toBe('/visits?selected=v9');
  });

  it('keeps the saved visit when a payment is refused, rather than inviting a second one', async () => {
    const { harness, page } = await newVisit();
    (page as BillingPage).form.get('billing.payments.0.amount')!.setValue(100);
    page.store.save();

    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/visits'))
      .flush({ _id: 'v9', code: 'V-0009', status: 'pending', priority: 'normal', invoice: INVOICE });
    await settle(harness);
    http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/payments'))
      .flush({ success: false, message: 'Day is closed' }, { status: 400, statusText: 'Bad Request' });
    await settle(harness);

    // The save stood: the visit opens, and no second visit was asked for.
    expect(TestBed.inject(Router).url).toBe('/visits?selected=v9');
    expect(http.match((req) => req.method === 'POST' && req.url.endsWith('/visits'))).toHaveLength(0);
  });

  it('sends nothing to the invoice when the panel is left empty', async () => {
    const { harness, page } = await newVisit();
    page.store.save();
    const http = TestBed.inject(HttpTestingController);
    http.expectOne((req) => req.method === 'POST' && req.url.endsWith('/visits'))
      .flush({ _id: 'v9', code: 'V-0009', status: 'pending', priority: 'normal', invoice: INVOICE });
    await settle(harness);

    expect(http.match((req) => req.url.includes('/invoices/') || req.url.endsWith('/payments'))).toHaveLength(0);
  });
});

/**
 * Cancelling a payment from the visit. The server keeps it, marked, and
 * recounts the invoice — so the screen asks first, sends the cancel, and reads
 * the invoice and its payments again: the amount shows as owed, and the
 * cancelled payment stays in the list, struck through, with nothing to cancel.
 */
describe('cancelling a payment on the visit', () => {
  it('asks, cancels, and reads the invoice again — which now owes the amount', async () => {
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
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);

    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'in_progress',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush([{ _id: 'i1', visit: 'v1', test, status: 'pending', price: 150 }] as VisitItem[]);
    }
    await settle(harness);

    const invoice = (paid: number) => ({
      _id: 'inv1',
      visit: 'v1',
      status: paid >= 150 ? 'paid' : 'partially_paid',
      subtotal: 150,
      discountAmount: 0,
      insuranceCoverage: 0,
      patientShare: 150,
      total: 150,
      paidAmount: paid,
      remainingAmount: 150 - paid,
    });
    const PAY1 = { _id: 'pay1', invoice: 'inv1', amount: 100, method: 'cash', createdAt: '2026-09-30T09:00:00.000Z' };
    const PAY2 = { _id: 'pay2', invoice: 'inv1', amount: 50, method: 'card', createdAt: '2026-09-30T10:00:00.000Z' };
    const VOID = { _id: 'pay0', invoice: 'inv1', amount: 30, method: 'cash', createdAt: '2026-09-30T08:00:00.000Z', cancelledAt: '2026-09-30T08:05:00.000Z' };
    const serve = async (paid: number, payments: object[]) => {
      for (const request of http.match((req) => req.method === 'GET' && req.url.includes('/invoices'))) {
        request.flush({ data: [invoice(paid)], pagination: { page: 1, per: 20, total: 1 } });
      }
      await settle(harness);
      for (const request of http.match((req) => req.method === 'GET' && req.url.includes('/payments'))) {
        request.flush({ data: payments, pagination: { page: 1, per: 20, total: payments.length } });
      }
      await settle(harness);
    };
    await serve(150, [PAY2, PAY1, VOID]);

    const host = harness.routeNativeElement as HTMLElement;
    const rows = () => [...host.querySelectorAll<HTMLElement>('[data-visit-payment]')];
    expect(rows()).toHaveLength(3);
    // Paid in full: nothing to take.
    expect(host.querySelector('[data-take-payment]')).toBeNull();
    // The one already cancelled is marked and offers nothing; the others can be cancelled.
    const voided = rows()[2];
    expect(voided.hasAttribute('data-cancelled')).toBe(true);
    expect(voided.querySelector('[data-payment-cancelled]')).not.toBeNull();
    expect(voided.querySelector('[data-visit-payment-cancel]')).toBeNull();
    expect(rows().filter((row) => row.querySelector('[data-visit-payment-cancel]'))).toHaveLength(2);

    rows()[0].querySelector<HTMLButtonElement>('[data-visit-payment-cancel] button')!.click();
    await Promise.resolve();
    expect(asked).toEqual(['lis.payments.cancelTitle']);
    const cancel = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/payments/pay2/cancel'));
    cancel.flush({ ...PAY2, cancelledAt: '2026-09-30T11:00:00.000Z' });
    await settle(harness);

    // Read again: the invoice owes the 50, and the payment stays listed, cancelled.
    await serve(100, [{ ...PAY2, cancelledAt: '2026-09-30T11:00:00.000Z' }, PAY1, VOID]);
    expect(host.querySelector('[data-take-payment]')).not.toBeNull();
    expect(rows()[0].hasAttribute('data-cancelled')).toBe(true);
    expect(rows().filter((row) => row.querySelector('[data-visit-payment-cancel]'))).toHaveLength(1);
  });
});

/**
 * A cancelled visit on its own page: shown with who and when, never saved —
 * the server refuses every edit to one — and not offered for cancelling again.
 * A live one with no result offers the cancel, beside its payments.
 */
describe('a cancelled visit on its page', () => {
  async function open(status: string, items: object[]) {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status,
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
        ...(status === 'cancelled' ? { cancelledAt: '2026-09-30T11:00:00.000Z', cancelReason: 'patient left' } : {}),
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) request.flush(items);
    await settle(harness);
    for (const request of http.match((req) => req.url.includes('/invoices') || req.url.includes('/payments'))) {
      request.flush({ data: [], pagination: { page: 1, per: 20, total: 0 } });
    }
    await settle(harness);
    return harness.routeNativeElement as HTMLElement;
  }

  it('is shown cancelled, with no save bar and no second cancel', async () => {
    const host = await open('cancelled', [{ _id: 'i1', visit: 'v1', test, status: 'pending', price: 150 }]);
    expect(host.querySelector('[data-visit-cancelled]')?.textContent).toContain('patient left');
    expect(host.querySelector('app-form-save-bar')).toBeNull();
    expect(host.querySelector('[data-cancel-visit]')).toBeNull();
  });

  it('offers the cancel on a live visit with no result, and not once one is entered', async () => {
    const live = await open('pending', [{ _id: 'i1', visit: 'v1', test, status: 'pending', price: 150 }]);
    expect(live.querySelector('[data-cancel-visit]')).not.toBeNull();
    expect(live.querySelector('app-form-save-bar')).not.toBeNull();

    const worked = await open('in_progress', [{ _id: 'i1', visit: 'v1', test, status: 'resulted', price: 150, result: { _id: 'r1', status: 'resulted' } }]);
    expect(worked.querySelector('[data-cancel-visit]')).toBeNull();
  });
});

describe('the clinical questions on a visit', () => {
  /** The catalogue as the picker keeps it: what each test asks at reception. */
  function flushCatalogue(rows: object[]): void {
    const http = TestBed.inject(HttpTestingController);
    const pending = () => http.match((req) => req.url.includes('test-definitions'));
    for (let requests = pending(); requests.length; requests = pending()) {
      for (const request of requests) request.flush({ data: rows });
    }
  }

  const asked = (host: HTMLElement) =>
    [...host.querySelectorAll('[data-clinical-question]')].map((row) => row.getAttribute('data-clinical-question'));

  it('asks what the picked tests ask, each question once, and saves an answer for every one', async () => {
    const { harness, page, host } = await newVisit();
    flushCatalogue([
      { ...test, _id: 't1', clinicalQuestions: ['anticoagulant', 'fasting'] },
      { ...test, _id: 't2', name: 'Glucose', code: 'GLU', clinicalQuestions: ['fasting'] },
    ]);
    await settle(harness);

    expect(asked(host)).toEqual(['fasting', 'anticoagulant']);
    expect(host.querySelector('[data-clinical-none]')).toBeNull();

    page.form.get('clinicalAnswers')?.setValue([{ key: 'fasting', value: true, detail: 12 }]);
    await settle(harness);
    // Fasting is answered yes, so its hours are asked.
    expect(host.querySelector('[data-clinical-question="fasting"] [data-clinical-detail]')).not.toBeNull();
    expect(host.querySelector('[data-clinical-question="anticoagulant"] [data-clinical-detail]')).toBeNull();

    page.store.save();
    const body = postedBody();
    // The switch nobody touched is saved as the "no" it shows.
    expect(body['clinicalAnswers']).toEqual([
      { key: 'fasting', value: true, detail: 12 },
      { key: 'anticoagulant', value: false },
    ]);
    // The two old flags are the server's to set now.
    expect(body).not.toHaveProperty('fasting');
    expect(body).not.toHaveProperty('onBloodThinners');
  });

  it('asks nothing when no picked test does, and drops the answer of a test taken off', async () => {
    const { harness, page, host } = await newVisit();
    flushCatalogue([{ ...test, _id: 't1' }, { ...test, _id: 't2', clinicalQuestions: ['biotin'] }]);
    await settle(harness);
    page.form.get('clinicalAnswers')?.setValue([{ key: 'biotin', value: true }]);

    page.form.get('tests')?.setValue(['t1'], { emitModelToViewChange: false });
    await settle(harness);
    expect(asked(host)).toEqual([]);
    expect(host.querySelector('[data-clinical-none]')).not.toBeNull();

    page.store.save();
    expect(postedBody()['clinicalAnswers']).toEqual([]);
  });

  it('reads a visit recorded before the questions from its two flags, and keeps showing them', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/visits/v1/edit');
    const http = TestBed.inject(HttpTestingController);
    for (const request of http.match((req) => req.url.endsWith('/visits/v1'))) {
      request.flush({
        _id: 'v1',
        code: 'V-0001',
        status: 'pending',
        priority: 'normal',
        patient: { _id: 'p1', name: 'Sara Ali', code: 'P-0001', gender: 'female' },
        fasting: true,
      });
    }
    for (const request of http.match((req) => req.url.endsWith('/visits/v1/items'))) {
      request.flush([{ _id: 'i1', visit: 'v1', test, status: 'pending', price: 65 }] as VisitItem[]);
    }
    // The CBC asks nothing — but the visit says the patient was fasting.
    flushCatalogue([{ ...test, _id: 't1' }]);
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(asked(host)).toEqual(['fasting']);
    expect(host.querySelector('[data-clinical-question="fasting"] [data-clinical-detail]')).not.toBeNull();

    const page = harness.routeDebugElement?.componentInstance as Page;
    page.form.get('priority')?.setValue('urgent', { emitModelToViewChange: false });
    page.store.save();
    const patch = http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/visits/v1'));
    expect((patch.request.body as Record<string, unknown>)['clinicalAnswers']).toEqual([{ key: 'fasting', value: true }]);
  });
});
