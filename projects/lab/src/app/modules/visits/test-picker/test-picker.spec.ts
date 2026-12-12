import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, Validators } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { TestPicker } from './test-picker';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

@Component({
  imports: [TestPicker],
  template: `<app-test-picker [control]="control" [exclude]="exclude"></app-test-picker>`,
})
class Host {
  readonly control = new FormControl<string[]>([], {
    nonNullable: true,
    validators: [Validators.required, Validators.minLength(1)],
  });
  readonly exclude = ['t3'];
}

/** The same picker where the laboratory collects on save: picked tests can be held for later. */
@Component({
  imports: [TestPicker],
  template: `<app-test-picker [control]="control" [exclude]="exclude" [later]="later"></app-test-picker>`,
})
class LaterHost extends Host {
  readonly later = new FormControl<string[]>([], { nonNullable: true });
}

// The category comes populated from the list, or as a bare id.
const CATALOGUE = [
  { _id: 't1', name: 'Complete Blood Count', code: 'CBC', sampleType: 'blood', turnaroundTime: 4, category: { _id: 'c1' } },
  { _id: 't2', name: 'Urine Analysis', code: 'URINE', sampleType: 'urine', turnaroundTime: 2, category: 'c2' },
  { _id: 't3', name: 'Glucose', code: 'GLU', sampleType: 'blood', turnaroundTime: 1, category: 'c1' },
];

const catalogueRequests = (http: HttpTestingController) =>
  http.match((req) => req.url.includes('test-definitions'));

/** Answers every catalogue request — the stamp, then the pages it calls for. */
function flushCatalogue(http: HttpTestingController): void {
  for (let requests = catalogueRequests(http); requests.length; requests = catalogueRequests(http)) {
    for (const request of requests) request.flush({ data: CATALOGUE });
  }
}

async function render(component: typeof Host = Host) {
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
      provideRouter([]),
    ] as never[],
  });

  const fixture = TestBed.createComponent(component);
  fixture.detectChanges();

  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.url.includes('test-categories'))) {
    request.flush({
      data: [
        { _id: 'c1', name: 'Haematology', code: 'HAEM', color: '#b91c1c', status: 'active' },
        { _id: 'c2', name: 'Urinalysis', code: 'URIN', color: '#ca8a04', status: 'active' },
      ],
    });
  }
  flushCatalogue(http);
  await fixture.whenStable();
  fixture.detectChanges();

  const host = fixture.nativeElement as HTMLElement;
  const options = () => [...host.querySelectorAll<HTMLButtonElement>('[data-picker-option]')];
  const search = host.querySelector<HTMLInputElement>('[data-picker-search]')!;
  const type = async (text: string) => {
    search.value = text;
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const later = (fixture.componentInstance as Partial<LaterHost>).later ?? null;
  return { fixture, host, http, options, search, type, control: fixture.componentInstance.control, later };
}

/** Picking a visit's tests: find, pick, review — and never a test the visit already has. */
describe('the test picker', () => {
  it('lists the catalogue with its categories, the visit’s own tests ticked and unpickable', async () => {
    const { host, options } = await render();

    expect(options()).toHaveLength(3);
    expect(host.querySelector('[data-picker-categories]')?.textContent).toContain('Haematology');
    expect(options()[2].disabled).toBe(true);
    expect(options()[2].textContent).toContain('lis.visits.picker.onVisit');
  });

  it('draws the list in a virtual viewport', async () => {
    const { host } = await render();
    expect(host.querySelector('cdk-virtual-scroll-viewport[data-picker-list]')).not.toBeNull();
  });

  it('picks by click into the basket, and counts the samples the picked tests need', async () => {
    const { fixture, host, options, control } = await render();

    options()[0].click();
    options()[1].click();
    fixture.detectChanges();

    expect(control.value).toEqual(['t1', 't2']);
    const picked = [...host.querySelectorAll('[data-picker-picked]')].map((row) => row.textContent);
    expect(picked).toHaveLength(2);
    // The basket names each test; its code is in the catalogue row it was picked from.
    expect(picked[0]).toContain('Complete Blood Count');
    const samples = host.querySelector('[data-picker-samples]')?.textContent ?? '';
    expect(samples).toContain('lis.sampleType.blood');
    expect(samples).toContain('lis.sampleType.urine');

    // Clicking a picked test again puts it back.
    options()[0].click();
    fixture.detectChanges();
    expect(control.value).toEqual(['t2']);
  });

  it('works from the keyboard: arrows move, Enter picks, Backspace in an empty search takes the last out', async () => {
    const { fixture, search, control } = await render();
    const key = (name: string) => search.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true }));

    key('ArrowDown');
    key('Enter');
    fixture.detectChanges();
    expect(control.value).toEqual(['t2']);

    // The visit's own test cannot be picked, even by Enter.
    key('ArrowDown');
    key('Enter');
    expect(control.value).toEqual(['t2']);

    key('Backspace');
    fixture.detectChanges();
    expect(control.value).toEqual([]);
  });

  it('searches as it is typed, without asking the server', async () => {
    const { http, options, type } = await render();

    await type('blood count');
    expect(options().map((option) => option.textContent)).toEqual([expect.stringContaining('Complete Blood Count')]);

    await type('nothing like it');
    expect(options()).toHaveLength(0);

    expect(catalogueRequests(http)).toHaveLength(0);
  });

  it('types Latin on an Arabic keyboard: the keys of «ؤلاؤ» search for cbc', async () => {
    const { fixture, options, search } = await render();
    search.focus();
    for (const [key, code] of [['ؤ', 'KeyC'], ['لا', 'KeyB'], ['ؤ', 'KeyC']]) {
      const press = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true });
      search.dispatchEvent(press);
      expect(press.defaultPrevented).toBe(true);
    }
    await fixture.whenStable();
    fixture.detectChanges();

    expect(search.value).toBe('cbc');
    expect(options().map((option) => option.textContent)).toEqual([expect.stringContaining('Complete Blood Count')]);
  });

  it('puts a test whose code or name starts with what was typed first, so Enter picks it', async () => {
    const { fixture, search, type, control } = await render();

    // "u" is in every name here; URINE is the one whose code starts with it.
    await type('u');
    search.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(control.value).toEqual(['t2']);
  });

  it('clears the search after a pick, back to the whole catalogue, with the focus kept in the box', async () => {
    const { fixture, http, options, search, type, control } = await render();

    await type('cbc');
    expect(options()).toHaveLength(1);

    options()[0].click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(control.value).toEqual(['t1']);
    expect(search.value).toBe('');
    expect(document.activeElement).toBe(search);
    expect(options()).toHaveLength(3);
    expect(catalogueRequests(http)).toHaveLength(0);
  });

  it('leaves the search as it was when a test is unpicked', async () => {
    const { fixture, options, search, type, control } = await render();
    options()[0].click();
    fixture.detectChanges();

    await type('cbc');
    options()[0].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(control.value).toEqual([]);
    expect(search.value).toBe('cbc');
  });

  it('removes a test from the basket', async () => {
    const { fixture, host, options, control } = await render();
    options()[1].click();
    fixture.detectChanges();

    host.querySelector<HTMLButtonElement>('[data-picker-picked] button')!.click();
    fixture.detectChanges();
    expect(control.value).toEqual([]);
  });

  it('follows the control: a value set from outside shows, and a server refusal shows under it', async () => {
    const { fixture, host, control } = await render();

    control.setValue(['t1']);
    fixture.detectChanges();
    expect(host.querySelectorAll('[data-picker-picked]')).toHaveLength(1);

    control.setErrors({ server: 'Already on this visit' });
    control.markAsTouched();
    fixture.detectChanges();
    expect(host.querySelector('[data-picker-error]')?.textContent).toContain('Already on this visit');
  });

  it('narrows to a category in place, populated or not, without asking the server', async () => {
    const { fixture, host, http, options } = await render();
    const chips = () => [...host.querySelectorAll<HTMLButtonElement>('[data-picker-categories] button')];

    chips()[1].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(options().map((option) => option.textContent)).toEqual([
      expect.stringContaining('Complete Blood Count'),
      expect.stringContaining('Glucose'),
    ]);

    chips()[2].click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(options()).toHaveLength(1);

    expect(catalogueRequests(http)).toHaveLength(0);
  });

  it('opens the next picker on the kept catalogue, checking only that it is still current', async () => {
    const { fixture, http } = await render();
    fixture.destroy();

    const again = TestBed.createComponent(Host);
    again.detectChanges();
    await again.whenStable();
    again.detectChanges();

    const opened = (again.nativeElement as HTMLElement).querySelectorAll('[data-picker-option]');
    expect(opened).toHaveLength(3);

    // The one request: the stamp. Unchanged, so no page is read again.
    const stamp = catalogueRequests(http);
    expect(stamp).toHaveLength(1);
    expect(stamp[0].request.params.get('limit')).toBe('1');
    stamp[0].flush({ data: CATALOGUE });
    expect(catalogueRequests(http)).toHaveLength(0);
  });

  it('offers nothing about holding a test where the laboratory has the «collect» step', async () => {
    const { fixture, host, options } = await render();
    options()[0].click();
    fixture.detectChanges();
    expect(host.querySelector('[data-picker-picked]')).not.toBeNull();
    expect(host.querySelector('[data-picker-later]')).toBeNull();
  });

  it('holds a picked test for later: out of the sample counts, kept within what is picked', async () => {
    const { fixture, host, options, control, later } = await render(LaterHost);
    options()[0].click(); // CBC — blood
    options()[1].click(); // urine
    fixture.detectChanges();

    const toggles = () => [...host.querySelectorAll<HTMLButtonElement>('[data-picker-later]')];
    expect(toggles()).toHaveLength(2);
    expect(toggles()[0].getAttribute('aria-pressed')).toBe('false');

    toggles()[0].click();
    fixture.detectChanges();
    expect(later!.value).toEqual(['t1']);
    expect(toggles()[0].getAttribute('aria-pressed')).toBe('true');
    // Its tube is not drawn now: the counts say urine only, and one held.
    const samples = host.querySelector('[data-picker-samples]')?.textContent ?? '';
    expect(samples).not.toContain('lis.sampleType.blood');
    expect(samples).toContain('lis.sampleType.urine');
    expect(host.querySelector('[data-picker-held]')).not.toBeNull();

    // Taken out of the basket, it is no longer held — the server refuses a held test not on the save.
    options()[0].click();
    fixture.detectChanges();
    expect(control.value).toEqual(['t2']);
    expect(later!.value).toEqual([]);
    expect(host.querySelector('[data-picker-held]')).toBeNull();

    // Pressed twice, back into what is drawn now.
    toggles()[0].click();
    toggles()[0].click();
    fixture.detectChanges();
    expect(later!.value).toEqual([]);
  });
});
