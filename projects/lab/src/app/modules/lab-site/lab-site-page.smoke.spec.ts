import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import arBundle from '../../../../public/i18n/ar.json';
import enBundle from '../../../../public/i18n/en.json';
import { LabSiteView, SITE_ICONS, SITE_SECTION_TYPES } from './data-access/lab-site.models';
import { LabSitePage, contentOf } from './lab-site-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const T1 = 'aaaaaaaaaaaaaaaaaaaaaaa1';
const T2 = 'aaaaaaaaaaaaaaaaaaaaaaa2';

const VIEW: LabSiteView = {
  content: {
    lang: 'ar',
    tagline: 'نتائج دقيقة في نفس اليوم',
    accent: 'teal',
    cover: '',
    phones: ['01000000100'],
    whatsapp: '201000000100',
    email: '',
    facebook: '',
    instagram: '',
    mapUrl: '',
    hours: 'يوميًا 8 – 10',
    homeVisits: { enabled: true, note: 'داخل المدينة' },
    sections: [
      { type: 'text', id: 'about', title: 'عن المعمل', body: 'منذ 2010.', image: '' },
      { type: 'cards', id: 'services', title: 'خدماتنا', items: [{ icon: 'wa', title: 'نتائج على واتساب', text: '' }] },
      { type: 'tests', id: 'tests', title: 'تحاليل مختارة', testIds: [T1], showPrices: true },
      { type: 'branches', id: 'branches', title: 'فروعنا' },
    ],
    branches: [{ branchId: 'b2', show: false, hours: '', mapUrl: '' }],
  },
  siteState: 'published',
  publishedAt: '2026-11-25T10:00:00.000Z',
  code: 'rawaa',
  url: 'https://rawaa.spacea.dev/',
  offline: false,
  lab: { name: { ar: 'معامل رُواء', en: 'Rawaa Labs' }, logo: '', phone: '01000000100', whatsapp: '', email: '' },
  branches: [
    { _id: 'b1', name: { ar: 'الفرع الرئيسي', en: 'Main' }, address: 'المنصورة', phone: '', isActive: true },
    { _id: 'b2', name: { ar: 'فرع الجامعة', en: 'University' }, address: '', phone: '', isActive: true },
    { _id: 'b3', name: { ar: 'فرع مغلق', en: 'Closed' }, address: '', phone: '', isActive: false },
  ],
  tests: [
    { id: T1, name: 'Complete Blood Count', category: 'Haematology', price: 150 },
    { id: T2, name: 'HbA1c', category: 'Diabetes', price: 220 },
  ],
};

function render() {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(LabSitePage);
  fixture.detectChanges();
  return { fixture, http: TestBed.inject(HttpTestingController) };
}

async function loaded() {
  const { fixture, http } = render();
  http.expectOne((r) => r.url.endsWith('/lab-site') && r.method === 'GET').flush(VIEW);
  await fixture.whenStable();
  fixture.detectChanges();
  return { fixture, http, el: fixture.nativeElement as HTMLElement };
}

describe('LabSitePage — smoke', () => {
  it('a page the platform stopped says so, and offers no Publish', async () => {
    const { fixture, http } = render();
    http.expectOne((r) => r.url.endsWith('/lab-site') && r.method === 'GET').flush({ ...VIEW, held: true });
    await fixture.whenStable();
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.querySelector('[data-site-held]')).toBeTruthy();
    expect(el.querySelector('[data-site-state]')?.textContent).toContain('lis.labSite.state.held');
    expect(el.querySelector('[data-site-publish] button')?.hasAttribute('disabled')).toBe(true);
    expect(el.querySelector('[data-site-unpublish]')).toBeNull();
    http.match(() => true).forEach((r) => r.flush({ html: '' }));
    fixture.destroy();
  });

  it('renders the sections in order, the branches (active ones), the chosen tests, and the preview', async () => {
    const { fixture, http, el } = await loaded();
    expect(el.querySelector('[data-site-url]')?.textContent).toContain('https://rawaa.spacea.dev/');
    expect([...el.querySelectorAll('[data-site-section]')].map((s) => s.getAttribute('data-site-section'))).toEqual(['text', 'cards', 'tests', 'branches']);
    expect(el.querySelectorAll('[data-site-branch]').length).toBe(2); // the closed branch is not offered
    const boxes = el.querySelectorAll<HTMLInputElement>('[data-site-tests] li input[type=checkbox]');
    expect([...boxes].map((b) => b.checked)).toEqual([true, false]); // the chosen one first

    // The branches section is there already: it is not offered a second time.
    expect(el.querySelector('[data-add-section="branches"]')).toBeNull();
    expect(el.querySelector('[data-add-section="faq"]')).toBeTruthy();

    const preview = http.expectOne((r) => r.url.endsWith('/lab-site/preview'));
    expect(preview.request.body.sections.map((s: { type: string }) => s.type)).toEqual(['text', 'cards', 'tests', 'branches']);
    expect(preview.request.body.branches).toEqual([
      { branchId: 'b1', show: true, hours: '', mapUrl: '' },
      { branchId: 'b2', show: false, hours: '', mapUrl: '' },
    ]);
    preview.flush({ html: '<!doctype html><p>page</p>' });
    fixture.destroy();
  });

  it('adds a section, moves it, and chooses a test', async () => {
    const { fixture, el } = await loaded();
    const page = fixture.componentInstance as unknown as {
      addSection(type: string): void;
      moveSection(i: number, by: number): void;
      toggleTest(i: number, id: string): void;
      form: { getRawValue(): Record<string, any> };
    };
    page.addSection('faq');
    page.moveSection(4, -1);
    page.toggleTest(2, T2);
    fixture.detectChanges();
    const content = contentOf(page.form.getRawValue());
    expect(content.sections.map((s) => s.type)).toEqual(['text', 'cards', 'tests', 'faq', 'branches']);
    expect((content.sections[2] as { testIds: string[] }).testIds).toEqual([T1, T2]);
    expect(el.querySelectorAll('[data-site-section]').length).toBe(5);
    fixture.destroy();
  });
});

describe('contentOf — the form as the API reads it', () => {
  it('trims, keeps WhatsApp digits only, and drops empty rows and empty items', () => {
    const content = contentOf({
      lang: 'en',
      tagline: '  hi  ',
      phones: [{ value: ' 0100 ' }, { value: '' }],
      whatsapp: '+20 100-000',
      sections: [
        { type: 'cards', id: 'c', title: ' T ', items: [{ icon: 'wa', title: ' A ', text: ' a ' }, { icon: 'check', title: '', text: 'x' }] },
        { type: 'packages', id: 'p', title: 'P', items: [{ name: 'Basic', includes: 'CBC', price: '350', oldPrice: '' }, { name: '', includes: '', price: null, oldPrice: null }] },
        { type: 'faq', id: 'f', title: 'F', items: [{ q: '', a: 'x' }] },
      ],
      branches: [],
      homeVisits: { enabled: true, note: ' n ' },
    });
    expect(content.lang).toBe('en');
    expect(content.tagline).toBe('hi');
    expect(content.phones).toEqual(['0100']);
    expect(content.whatsapp).toBe('20100000');
    expect(content.sections[0]).toEqual({ type: 'cards', id: 'c', title: 'T', items: [{ icon: 'wa', title: 'A', text: 'a' }] });
    expect(content.sections[1]).toEqual({ type: 'packages', id: 'p', title: 'P', items: [{ name: 'Basic', includes: 'CBC', price: 350, oldPrice: null }] });
    expect(content.sections[2]).toEqual({ type: 'faq', id: 'f', title: 'F', items: [] });
  });

  it('has its words in both bundles: every section kind and every icon', () => {
    for (const bundle of [arBundle, enBundle] as Record<string, any>[]) {
      const site = bundle['lis']['labSite'];
      for (const type of SITE_SECTION_TYPES) {
        expect(site.types[type]).toBeTruthy();
        expect(site.newSection[type]).toBeTruthy();
      }
      for (const icon of SITE_ICONS) expect(site.icons[icon]).toBeTruthy();
    }
  });
});
