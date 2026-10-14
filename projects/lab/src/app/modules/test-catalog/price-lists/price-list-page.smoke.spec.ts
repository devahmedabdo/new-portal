import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { of } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes as appRoutes } from '../../../app.routes';
import { PriceListPage } from './price-list-page';
import { PriceWorkbook } from './price-workbook';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

@Component({ template: '' })
class ListStub {}

const routes: Routes = [
  { path: 'price-lists/new', component: PriceListPage },
  { path: 'price-lists/:id', component: PriceListPage },
  { path: 'price-lists', component: ListStub },
];

/** A list of three prices, as `GET /price-lists/:id` returns it. */
const LIST = {
  _id: 'list1',
  name: { ar: 'قائمة الشركات', en: 'قائمة الشركات' },
  type: 'insurance',
  isDefault: false,
  items: [
    { test: { _id: 'test1', name: 'Random Blood Glucose', code: 'RBS' }, price: 120 },
    { test: { _id: 'test2', name: 'Complete Blood Count', code: 'CBC' }, price: 250 },
    // Priced once, deleted from the catalogue since: the server populates null.
    { test: null, price: 90 },
  ],
};

let workbook: { download: ReturnType<typeof vi.fn>; read: ReturnType<typeof vi.fn> };

function configure(): void {
  workbook = {
    download: vi.fn(async (_rows: unknown[], _lang: 'ar' | 'en', _name: string) => undefined),
    read: vi.fn(async () => ({ items: [], blank: 0, ignored: 0 })),
  };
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
      { provide: PriceWorkbook, useValue: workbook },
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
  form: { get(name: string): { setValue(value: unknown, options?: object): void; value: unknown } | null };
  store: { save(): void };
  downloadTemplate(): void;
  importFile(input: HTMLInputElement): Promise<void>;
};

/** The page on an existing list, with its prices flushed. */
async function openList() {
  configure();
  const harness = await RouterTestingHarness.create('/price-lists/list1');
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.method === 'GET' && req.url.endsWith('/price-lists/list1'))) {
    request.flush(LIST);
  }
  await settle(harness);
  return {
    harness,
    http,
    page: harness.routeDebugElement?.componentInstance as Page,
    host: harness.routeNativeElement as HTMLElement,
  };
}

const priceRows = (host: HTMLElement) => host.querySelectorAll('[data-price-row]');
/** The inner input of each row's `sa-control`. */
const priceInputs = (host: HTMLElement) =>
  [...host.querySelectorAll<HTMLInputElement>('[data-price-input] input')];

/** Types into a row's price field and leaves it, as a finger would. */
function typePrice(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
  // `focusout`, not `blur`: the listener is on the component, and blur does not
  // bubble out of the input inside it.
  input.dispatchEvent(new Event('focusout', { bubbles: true }));
}

/**
 * A price list is a page, not a dialog.
 *
 * Its prices are hundreds of rows, a spreadsheet round trip and a report of
 * what an import changed — none of which fits in a modal, and the modal it
 * replaced rendered every row of a real catalogue at once.
 */
describe('the price list page', () => {
  it('is routed, with the new-list path ahead of the id one', () => {
    const shell = (appRoutes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    const at = (path: string) => shell.findIndex((route) => route.path === path);

    expect(at('price-lists/new')).toBeGreaterThanOrEqual(0);
    // Otherwise "new" is loaded as a list id, and the page asks for /price-lists/new.
    expect(at('price-lists/new')).toBeLessThan(at('price-lists/:id'));
  });

  it('asks for ONE name, and stores it in both languages', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/price-lists/new');
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    // One name field, not the ar/en pair every other form here has.
    expect(host.querySelectorAll('sa-control[formcontrolname="name"], sa-control').length).toBeGreaterThan(0);
    expect(host.querySelector('[formgroupname="name"]')).toBeNull();

    const page = harness.routeDebugElement?.componentInstance as Page;
    page.form.get('name')?.setValue('قائمة الشركات', { emitModelToViewChange: false });
    page.store.save();

    const request = TestBed.inject(HttpTestingController).expectOne(
      (req) => req.method === 'POST' && req.url.endsWith('/price-lists'),
    );
    // The contract stays bilingual — invoices and the portal read it through
    // `| localized` — so the one name is written to both halves.
    expect(request.request.body).toMatchObject({ name: { ar: 'قائمة الشركات', en: 'قائمة الشركات' } });
  });

  it('opens an existing list with its name in one field and its prices in a table', async () => {
    const { page, host } = await openList();

    expect(page.form.get('name')?.value).toBe('قائمة الشركات');
    expect(priceRows(host)).toHaveLength(3);
    expect(host.querySelector('[data-price-rows]')?.textContent).toContain('Random Blood Glucose');
    // Each price is a field, not text: this is where they are edited.
    expect(priceInputs(host).map((input) => input.value)).toEqual(['120', '250', '90']);
  });

  it('says a new list must be saved before it can be priced', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/price-lists/new');
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('sa-alert')).not.toBeNull();
    expect(host.querySelector('[data-price-rows]')).toBeNull();
  });

  it('explains the spreadsheet round trip when asked', async () => {
    const { harness, host } = await openList();

    // Collapsed by default — it is an explanation, not a warning.
    expect(host.querySelector('[data-import-steps]')).toBeNull();
    host.querySelector<HTMLElement>('[data-how-toggle] button')?.click();
    await settle(harness);

    expect(host.querySelectorAll('[data-import-steps] li')).toHaveLength(3);
  });

  it('writes the sheet from every test the server names', async () => {
    const { harness, http, page } = await openList();

    page.downloadTemplate();
    http
      .expectOne((req) => req.method === 'GET' && req.url.endsWith('/price-lists/list1/template'))
      .flush([
        { testId: 'test1', code: 'RBS', name: 'Random Blood Glucose', price: 120, onList: true },
        { testId: 'test9', code: 'TSH', name: 'TSH', price: 180, onList: false },
      ]);
    await settle(harness);

    expect(workbook.download).toHaveBeenCalledOnce();
    expect(workbook.download.mock.calls[0][0]).toHaveLength(2);
  });

  it('shows ONLY the rows an import changed, with what they charged before', async () => {
    const { harness, http, page } = await openList();
    workbook.read.mockResolvedValue({ items: [{ testId: 'test1', price: 130 }], blank: 2, ignored: 1 });

    await page.importFile({ files: [new File([''], 'prices.xlsx')], value: '' } as never);

    const request = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.endsWith('/price-lists/list1/items/import'),
    );
    expect(request.request.body).toEqual({ items: [{ testId: 'test1', price: 130 }] });
    request.flush({
      updated: 1,
      added: 0,
      unchanged: 2,
      skipped: ['test9'],
      changed: [{ testId: 'test1', price: 130, was: 120, action: 'updated' }],
      list: { ...LIST, items: [{ test: { _id: 'test1', name: 'Random Blood Glucose', code: 'RBS' }, price: 130 }] },
    });
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('[data-import-result]')).not.toBeNull();
    // One row — the one that moved — not the whole list again.
    expect(priceRows(host)).toHaveLength(1);
    expect(host.querySelector('[data-old-price]')?.textContent).toContain('120');

    // And the whole list is one click away.
    host.querySelector<HTMLElement>('[data-show-all] button')?.click();
    await settle(harness);
    expect(host.querySelector('[data-import-result]')).toBeNull();
  });

  it('sends nothing when the file holds no test at all', async () => {
    const { http, page } = await openList();
    workbook.read.mockResolvedValue({ items: [], blank: 0, ignored: 12 });

    await page.importFile({ files: [new File([''], 'contacts.xlsx')], value: '' } as never);

    http.expectNone((req) => req.url.endsWith('/price-lists/list1/items/import'));
  });
});


/**
 * Editing prices where they are read.
 *
 * A price list is priced one number at a time as often as it is priced from a
 * spreadsheet — a single test's price changes, and opening a dialog for it is
 * three clicks and a wait. So each row carries its own field and its own switch,
 * and each writes on its own.
 */
describe('editing a price in its row', () => {
  const upsert = (http: HttpTestingController) =>
    http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/price-lists/list1/items'));

  it('writes the typed price when the field is left', async () => {
    const { harness, http, host } = await openList();

    typePrice(priceInputs(host)[0], '175');
    await settle(harness);

    const request = upsert(http);
    expect(request.request.body).toEqual({ testId: 'test1', price: 175 });
    // `isActive` is NOT sent: a price edit must not un-hide a row.
    expect(request.request.body).not.toHaveProperty('isActive');

    request.flush({ ...LIST, items: [{ test: { _id: 'test1', name: 'Random Blood Glucose', code: 'RBS' }, price: 175 }] });
    await settle(harness);
    expect(priceInputs(host)[0].value).toBe('175');
  });

  it('writes nothing for a field that was tabbed through', async () => {
    const { harness, http, host } = await openList();

    priceInputs(host)[0].dispatchEvent(new Event('focusout', { bubbles: true }));
    await settle(harness);

    http.expectNone((req) => req.method === 'PATCH');
  });

  it('puts the stored price back when the field was emptied', async () => {
    const { harness, http, host } = await openList();

    // Select-all, delete, tab away. An empty cell is not a price of zero, and a
    // field left blank has to show what the list still charges.
    typePrice(priceInputs(host)[0], '');
    await settle(harness);

    http.expectNone((req) => req.method === 'PATCH');
    expect(priceInputs(host)[0].value).toBe('120');
  });

  it('hides a price without touching what it charges', async () => {
    const { harness, http, host } = await openList();

    const toggle = host.querySelectorAll<HTMLInputElement>('[data-hide-price] input')[0];
    toggle.checked = true;
    // `bubbles`, because the listener is on `<sa-selection>` and the input that
    // fires is inside it — the component has no output of its own.
    toggle.dispatchEvent(new Event('change', { bubbles: true }));
    await settle(harness);

    // The price travels with it, so the server keeps the figure it charged.
    expect(upsert(http).request.body).toEqual({ testId: 'test1', price: 120, isActive: false });
  });

  it('shows a hidden row as hidden, switch and all', async () => {
    configure();
    const harness = await RouterTestingHarness.create('/price-lists/list1');
    for (const request of TestBed.inject(HttpTestingController).match((req) =>
      req.url.endsWith('/price-lists/list1'),
    )) {
      request.flush({
        ...LIST,
        items: [{ test: { _id: 'test1', name: 'Random Blood Glucose', code: 'RBS' }, price: 120, isActive: false }],
      });
    }
    await settle(harness);

    const host = harness.routeNativeElement as HTMLElement;
    expect(host.querySelector('[data-price-row].price-row-hidden')).not.toBeNull();
    expect(host.querySelector<HTMLInputElement>('[data-hide-price] input')?.checked).toBe(true);
  });

  it('narrows the rows to what was searched for', async () => {
    const { harness, host, page } = await openList();

    (page as never as { search: { set(value: string): void } }).search.set('cbc');
    await settle(harness);

    expect(priceRows(host)).toHaveLength(1);
    expect(host.querySelector('[data-price-rows]')?.textContent).toContain('Complete Blood Count');
    expect(host.querySelector('[data-price-count]')).not.toBeNull();
  });
});


/**
 * A refused save.
 *
 * This is the case a bound value cannot handle: the typed number is rejected, so
 * the price the field should show is the one it was already showing before the
 * edit — Angular sees no change in the binding and writes nothing, and the field
 * keeps a price the list does not charge. A real `FormControl` writes through
 * regardless, which is why each row has one.
 */
describe('a price the server refuses', () => {
  it('puts back the price the list still charges', async () => {
    const { harness, http, host } = await openList();

    typePrice(priceInputs(host)[0], '175');
    await settle(harness);

    http
      .expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/price-lists/list1/items'))
      .flush({ message: 'nope' }, { status: 422, statusText: 'Unprocessable Entity' });
    await settle(harness);

    expect(priceInputs(host)[0].value).toBe('120');
  });
});
