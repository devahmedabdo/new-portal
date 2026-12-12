import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { BulkActionsProvider } from '@space/ui-entity';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { DeletedReportTemplatesPage } from '../reports/templates/deleted-report-templates-page';
import { ReportTemplatesPage } from '../reports/templates/report-templates-page';
import { LabParametersPage } from './parameters/lab-parameters-page';
import { TestsPage } from './tests/tests-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const routes: Routes = [
  { path: 'test-definitions', component: TestsPage },
  { path: 'lab-parameters', component: LabParametersPage },
  { path: 'report-templates', component: ReportTemplatesPage },
  { path: 'report-templates/deleted', component: DeletedReportTemplatesPage },
];

/** Every confirm said yes — and the work the screen handed the dialog run, where the request lives. */
let asked: { titleKey?: string; messageKey?: string }[] = [];

function configure(): void {
  asked = [];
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
      {
        provide: ConfirmService,
        useValue: {
          ask: async (options: { titleKey?: string; messageKey?: string; action?: () => unknown }) => {
            asked.push(options);
            const work = options.action?.();
            if (isObservable(work)) await firstValueFrom(work);
            else await work;
            return true;
          },
        },
      },
    ] as never[],
  });
}

async function open(url: string, rows: Record<string, unknown>[]) {
  configure();
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.method === 'GET' && req.url.includes(url))) {
    request.flush({ items: rows, total: rows.length, page: 1, limit: 20 });
  }
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
  const menu = harness.routeDebugElement!.injector.get(BulkActionsProvider) as {
    actions: readonly { id: string }[];
    onAction(action: { id: string }, rows: unknown[]): void;
  };
  return { harness, http, menu, host: harness.routeNativeElement as HTMLElement };
}

/**
 * The owner, 2026-12-06: «عايز اضافة مسح التحاليل وتصميم التقارير». Both lists
 * could be restored from and never deleted from. A soft delete each, one call
 * per ticked row, and back from «deleted records».
 */
describe('deleting analyses', () => {
  const TWO = [
    { _id: 't1', name: 'Complete Blood Count', code: 'CBC', sampleType: 'blood', status: 'active' },
    { _id: 't2', name: 'Urine Analysis', code: 'CUA', sampleType: 'urine', status: 'active' },
  ];

  it('offers a checkbox column and a delete', async () => {
    const { host, menu } = await open('/test-definitions', TWO);
    expect(menu.actions.map((action) => action.id)).toEqual(['delete']);
    expect(host.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it('deletes every ticked analysis, one soft delete each', async () => {
    const { harness, http, menu } = await open('/test-definitions', TWO);
    menu.onAction({ id: 'delete' }, TWO);
    await harness.fixture.whenStable();

    const deletes = http.match((req) => req.method === 'DELETE');
    expect(deletes.map((request) => request.request.url.split('/').slice(-2).join('/'))).toEqual([
      'test-definitions/t1',
      'test-definitions/t2',
    ]);
    expect(asked[0]).toMatchObject({ titleKey: 'lis.tests.deleteTitle' });
  });
});

// The owner, 2026-12-11: the box that finds an analysis by name or code types
// English even on an Arabic keyboard — every analysis is named and coded in Latin.
describe('searching analyses', () => {
  const typeArabicKeys = (box: HTMLInputElement) => {
    box.focus();
    return [['ؤ', 'KeyC'], ['لا', 'KeyB'], ['ؤ', 'KeyC']].map(([key, code]) => {
      const press = new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true });
      box.dispatchEvent(press);
      return press.defaultPrevented;
    });
  };

  it('types the Latin of the keys pressed in the analyses’ search box', async () => {
    const { host } = await open('/test-definitions', []);
    const box = host.querySelector<HTMLInputElement>('app-search-item input')!;
    expect(typeArabicKeys(box)).toEqual([true, true, true]);
    expect(box.value).toBe('cbc');
  });

  it('leaves every other list’s search box as typed', async () => {
    const { host } = await open('/lab-parameters', []);
    const box = host.querySelector<HTMLInputElement>('app-search-item input')!;
    expect(typeArabicKeys(box)).toEqual([false, false, false]);
  });
});

// The owner, the same day as the deletes: «وضيف المسح لقائمة المؤشرات كمان». The server refuses a
// parameter an analysis still measures, so the screen asks first and deletes the rest.
describe('deleting parameters', () => {
  const HGB = { _id: 'p1', name: 'Haemoglobin', code: 'HGB', status: 'active', references: [] };
  const OLD = { _id: 'p2', name: 'Old reading', code: 'OLD', status: 'active', references: [] };

  function answerUsage(http: HttpTestingController, used: string[]): void {
    for (const request of http.match((req) => req.method === 'GET' && req.url.endsWith('/usage'))) {
      const id = request.request.url.split('/').at(-2)!;
      const total = used.includes(id) ? 1 : 0;
      request.flush({ parameter: { _id: id, code: '', name: '' }, tests: [], total });
    }
  }

  it('offers a checkbox column and a delete', async () => {
    const { host, menu } = await open('/lab-parameters', [HGB, OLD]);
    expect(menu.actions.map((action) => action.id)).toEqual(['delete']);
    expect(host.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it('deletes only the ticked parameters no analysis measures, and says which it kept', async () => {
    const { harness, http, menu } = await open('/lab-parameters', [HGB, OLD]);
    menu.onAction({ id: 'delete' }, [HGB, OLD]);
    answerUsage(http, ['p1']);
    await harness.fixture.whenStable();

    const deletes = http.match((req) => req.method === 'DELETE');
    expect(deletes.map((request) => request.request.url.split('/').at(-1))).toEqual(['p2']);
    expect(asked[0]).toMatchObject({
      titleKey: 'lis.parameters.deleteTitle',
      messageKey: 'lis.parameters.deleteMessageKeepsUsed',
    });
  });

  it('asks nothing and sends nothing when every ticked parameter is measured', async () => {
    const { harness, http, menu } = await open('/lab-parameters', [HGB]);
    menu.onAction({ id: 'delete' }, [HGB]);
    answerUsage(http, ['p1']);
    await harness.fixture.whenStable();

    expect(http.match((req) => req.method === 'DELETE')).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });
});

describe('deleting report designs', () => {
  const DEFAULT = { _id: 'd1', name: 'Standard', isDefault: true, status: 'active', tests: [] };
  const OTHER = { _id: 'd2', name: 'Chemistry', isDefault: false, status: 'active', tests: [] };

  it('offers a checkbox column and a delete', async () => {
    const { host, menu } = await open('/report-templates', [DEFAULT, OTHER]);
    expect(menu.actions.map((action) => action.id)).toEqual(['delete']);
    expect(host.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it('deletes the ticked designs but never the default, and says so', async () => {
    const { harness, http, menu } = await open('/report-templates', [DEFAULT, OTHER]);
    menu.onAction({ id: 'delete' }, [DEFAULT, OTHER]);
    await harness.fixture.whenStable();

    const deletes = http.match((req) => req.method === 'DELETE');
    expect(deletes.map((request) => request.request.url.split('/').at(-1))).toEqual(['d2']);
    expect(asked[0]).toMatchObject({ messageKey: 'lis.reportTemplates.deleteMessageKeepsDefault' });
  });

  it('asks nothing and sends nothing for the default alone', async () => {
    const { harness, http, menu } = await open('/report-templates', [DEFAULT]);
    menu.onAction({ id: 'delete' }, [DEFAULT]);
    await harness.fixture.whenStable();

    expect(http.match((req) => req.method === 'DELETE')).toHaveLength(0);
    expect(asked).toHaveLength(0);
  });

  it('lists a deleted design and restores it, one PATCH each', async () => {
    const deleted = { ...OTHER, status: 'deleted', deletedAt: '2026-12-06T10:00:00.000Z' };
    const { harness, http, menu, host } = await open('/report-templates/deleted', [deleted]);
    expect(host.textContent).toContain('Chemistry');
    expect(host.querySelector('[data-restore]')).not.toBeNull();

    menu.onAction({ id: 'restore' }, [deleted]);
    await harness.fixture.whenStable();
    const restores = http.match((req) => req.method === 'PATCH' && req.url.endsWith('/restore'));
    expect(restores.map((request) => request.request.url.split('/').at(-2))).toEqual(['d2']);
  });
});
