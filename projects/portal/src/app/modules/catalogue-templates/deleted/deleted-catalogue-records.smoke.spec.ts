import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap, provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { afterEach, describe, expect, it } from 'vitest';

import arBundle from '../../../../../public/i18n/ar.json';
import enBundle from '../../../../../public/i18n/en.json';
import { routes } from '../../../app.routes';
import { TemplateCategoriesApi, TemplateProfilesApi } from '../data-access/catalogue-templates.api';
import { TemplateLetterheadsApi } from '../data-access/letterheads.api';
import { TemplateReportDesignsApi } from '../data-access/report-designs.api';
import { DeletedCatalogueKind, DeletedCatalogueRecordsPage, DeletedRow } from './deleted-catalogue-records-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

/** Answers the queue, and records what was put back or purged. */
class FakeResource {
  purged: string[] = [];
  restored: string[] = [];
  constructor(private readonly rows: DeletedRow[]) {}
  deleted() {
    return of({ items: this.rows, pagination: null });
  }
  hardDelete(id: string) {
    this.purged.push(id);
    return of(null);
  }
  restore(id: string) {
    this.restored.push(id);
    return of({});
  }
}

class YesConfirm {
  asked: string[] = [];
  async ask(options: { titleKey: string; action?: () => unknown }) {
    this.asked.push(options.titleKey);
    const work = options.action?.() as { subscribe?: (o: object) => void } | undefined;
    work?.subscribe?.({});
    return true;
  }
}

let fixture: ComponentFixture<unknown> | null = null;
afterEach(() => {
  fixture?.destroy();
  fixture = null;
});

const API: Record<DeletedCatalogueKind, unknown> = {
  categories: TemplateCategoriesApi,
  profiles: TemplateProfilesApi,
  letterheads: TemplateLetterheadsApi,
  reportDesigns: TemplateReportDesignsApi,
};

async function render(kind: DeletedCatalogueKind, rows: DeletedRow[], perms = true) {
  const resource = new FakeResource(rows);
  const confirm = new YesConfirm();
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({ config: { availableLangs: ['ar', 'en'], defaultLang: 'ar', reRenderOnLangChange: false }, loader: EchoLoader }),
      provideRouter([]),
      {
        provide: ActivatedRoute,
        useValue: {
          snapshot: { data: { deletedKind: kind }, queryParamMap: convertToParamMap({}), paramMap: convertToParamMap({}), queryParams: {} },
          queryParamMap: of(convertToParamMap({})),
          paramMap: of(convertToParamMap({})),
          queryParams: of({}),
          data: of({ deletedKind: kind }),
        },
      },
      { provide: API[kind], useValue: resource },
      { provide: ConfirmService, useValue: confirm },
      { provide: PermissionsService, useValue: { has: () => perms, hasAny: () => perms, hasAll: () => perms } },
    ] as never[],
  });
  const f = TestBed.createComponent(DeletedCatalogueRecordsPage);
  fixture = f;
  f.detectChanges();
  await f.whenStable();
  f.detectChanges();
  return { f, resource, confirm, host: f.nativeElement as HTMLElement };
}

const deletedRow = (id: string, name: DeletedRow['name'], code: string): DeletedRow => ({
  _id: id,
  name,
  code,
  status: 'deleted',
  deletedAt: '2026-11-16T18:00:00.000Z',
});

describe('the catalogue restore queues', () => {
  it.each<[DeletedCatalogueKind, DeletedRow['name']]>([
    ['categories', 'Immnulogy'],
    ['profiles', { ar: 'فوق 55 سنة', en: '55 years and over' }],
    ['letterheads', { ar: 'ترويسة', en: 'Letterhead' }],
    ['reportDesigns', { ar: 'تصميم', en: 'Design' }],
  ])('lists the deleted %s, each with restore and delete for ever', async (kind, name) => {
    const { host } = await render(kind, [deletedRow('r1', name, 'CODE-1')]);
    expect(host.querySelectorAll('[data-deleted-row]')).toHaveLength(1);
    expect(host.textContent).toContain('CODE-1');
    expect(host.querySelector('[data-purge]')).toBeTruthy();
    expect(host.querySelector('[data-restore]')).toBeTruthy();
    expect(host.textContent).not.toContain('[object Object]');
  });

  it('deletes for good after asking, through the collection the route names', async () => {
    const { f, host, resource, confirm } = await render('profiles', [deletedRow('p1', 'Old', 'OLD')]);
    (host.querySelector('[data-purge] button') as HTMLButtonElement).click();
    await f.whenStable();
    expect(confirm.asked).toEqual(['portal.catalogue.deleted.purgeTitle']);
    expect(resource.purged).toEqual(['p1']);
  });

  it('offers neither action without the grants', async () => {
    const { host } = await render('categories', [deletedRow('c1', 'X', 'X')], false);
    expect(host.querySelector('[data-purge]')).toBeNull();
    expect(host.querySelector('[data-restore]')).toBeNull();
  });

  it('is routed for each of the four, before any :id route, and linked from each list', () => {
    const flat = routes.flatMap((route) => [route, ...(route.children ?? [])]);
    const paths = flat.map((route) => route.path);
    for (const path of ['catalogue/categories', 'catalogue/profiles', 'catalogue/letterheads', 'catalogue/report-designs']) {
      const deletedAt = paths.indexOf(`${path}/deleted`);
      expect(deletedAt, path).toBeGreaterThan(-1);
      const idAt = paths.indexOf(`${path}/:id`);
      if (idAt > -1) expect(deletedAt, path).toBeLessThan(idAt);
      const list = flat.find((route) => route.path === path);
      expect(JSON.stringify(list?.data), path).toContain(`/${path}/deleted`);
    }
  });

  it('has its copy in both languages', () => {
    type Bundle = { portal: { catalogue: { deleted: Record<string, string> } } };
    const ar = (arBundle as unknown as Bundle).portal.catalogue.deleted;
    const en = (enBundle as unknown as Bundle).portal.catalogue.deleted;
    expect(Object.keys(en).sort()).toEqual(Object.keys(ar).sort());
  });
});
