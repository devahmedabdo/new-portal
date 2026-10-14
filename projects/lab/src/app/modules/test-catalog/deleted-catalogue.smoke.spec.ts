import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Routes } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { ConfirmService } from '@space/ui-modal';
import { firstValueFrom, isObservable, of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { BulkActionsProvider } from '@space/ui-entity';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DeletedParametersPage } from './parameters/deleted-parameters-page';
import { DeletedTestsPage } from './tests/deleted-tests-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const routes: Routes = [
  { path: 'test-definitions/deleted', component: DeletedTestsPage },
  { path: 'lab-parameters/deleted', component: DeletedParametersPage },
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
      {
        // Says yes and runs the work the screen handed the dialog — where the
        // request lives, so a stub that only resolved true would assert nothing.
        provide: ConfirmService,
        useValue: {
          ask: async (options: { action?: () => unknown }) => {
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

async function open(url: string, path: string, rows: Record<string, unknown>[]) {
  configure();
  const harness = await RouterTestingHarness.create(url);
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.url.includes(path))) {
    request.flush({ items: rows, total: rows.length, page: 1, limit: 20 });
  }
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
  return { harness, http, host: harness.routeNativeElement as HTMLElement };
}

const TEST = {
  _id: 't1',
  name: 'Complete Blood Count',
  code: 'CBC',
  sampleType: 'blood',
  status: 'deleted',
  deletedAt: '2026-09-01T09:00:00.000Z',
};
const PARAMETER = {
  _id: 'p1',
  name: 'Haemoglobin',
  code: 'HGB',
  unit: 'g/dL',
  status: 'deleted',
  deletedAt: '2026-09-01T09:00:00.000Z',
};

/**
 * The catalogue's restore queues.
 *
 * Both entities are soft-deleted and carry a great deal with them — an analysis
 * its parameters, sections and rules; a parameter the identity every analysis
 * that measures it points at. Until now the API could restore either one and
 * nothing could LIST them, which meant the id was only findable in the
 * database.
 */
describe('the deleted analyses screen', () => {
  it('lists a deleted analysis and offers to restore it', async () => {
    const { host } = await open('/test-definitions/deleted', '/test-definitions/deleted', [TEST]);

    expect(host.textContent).toContain('Complete Blood Count');
    expect(host.textContent).toContain('CBC');
    expect(host.textContent).toContain('common.restore');
  });

  it('never lists a live analysis under a restore heading', async () => {
    const { host } = await open('/test-definitions/deleted', '/test-definitions/deleted', [
      TEST,
      { ...TEST, _id: 't2', name: 'Urine Analysis', code: 'CUA', status: 'active' },
    ]);

    expect(host.textContent).toContain('CBC');
    expect(host.textContent).not.toContain('CUA');
  });

  it('restores by id, with a PATCH', async () => {
    const { harness, http } = await open('/test-definitions/deleted', '/test-definitions/deleted', [TEST]);
    const page = harness.routeDebugElement?.componentInstance as { restore(row: { _id: string }): void };

    page.restore({ _id: 't1' });
    await harness.fixture.whenStable();

    expect(
      http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/test-definitions/t1/restore')),
    ).toBeTruthy();
  });
});

describe('the deleted parameters screen', () => {
  it('lists a deleted parameter with its unit, and offers to restore it', async () => {
    const { host } = await open('/lab-parameters/deleted', '/lab-parameters/deleted', [PARAMETER]);

    expect(host.textContent).toContain('Haemoglobin');
    expect(host.textContent).toContain('g/dL');
    expect(host.textContent).toContain('common.restore');
  });

  it('shows nothing where nothing was deleted', async () => {
    const { host } = await open('/lab-parameters/deleted', '/lab-parameters/deleted', []);
    expect(host.textContent).toContain('lis.common.noDeletedTitle');
  });

  it('restores by id, with a PATCH', async () => {
    const { harness, http } = await open('/lab-parameters/deleted', '/lab-parameters/deleted', [PARAMETER]);
    const page = harness.routeDebugElement?.componentInstance as { restore(row: { _id: string }): void };

    page.restore({ _id: 'p1' });
    await harness.fixture.whenStable();

    expect(
      http.expectOne((req) => req.method === 'PATCH' && req.url.endsWith('/lab-parameters/p1/restore')),
    ).toBeTruthy();
  });
});


describe('deleting for ever', () => {
  it('purges an analysis with a DELETE to its own hard endpoint', async () => {
    const { harness, http } = await open('/test-definitions/deleted', '/test-definitions/deleted', [TEST]);
    const page = harness.routeDebugElement?.componentInstance as { purge(row: { _id: string }): void };

    page.purge({ _id: 't1' });
    await harness.fixture.whenStable();

    expect(
      http.expectOne((req) => req.method === 'DELETE' && req.url.endsWith('/test-definitions/t1/hard')),
    ).toBeTruthy();
  });

  it('purges a parameter the same way', async () => {
    const { harness, http } = await open('/lab-parameters/deleted', '/lab-parameters/deleted', [PARAMETER]);
    const page = harness.routeDebugElement?.componentInstance as { purge(row: { _id: string }): void };

    page.purge({ _id: 'p1' });
    await harness.fixture.whenStable();

    expect(
      http.expectOne((req) => req.method === 'DELETE' && req.url.endsWith('/lab-parameters/p1/hard')),
    ).toBeTruthy();
  });

  it('offers it beside the restore, both on the row', async () => {
    const { host } = await open('/test-definitions/deleted', '/test-definitions/deleted', [TEST]);

    expect(host.querySelector('[data-purge]')).not.toBeNull();
    expect(host.querySelector('[data-restore]')).not.toBeNull();
  });
});


/**
 * Ticking rows on a restore queue.
 *
 * Neither API has a bulk restore, so each action is one call per row under a
 * single confirm — which is the whole reason to assert it: the fan-out is the
 * part that can quietly send one request and report success for twenty.
 */
describe('restoring and purging a selection', () => {
  const TWO = [TEST, { ...TEST, _id: 't2', code: 'CUA', name: 'Urine Analysis' }];

  it('offers a checkbox column and both actions', async () => {
    const { host, harness } = await open('/test-definitions/deleted', '/test-definitions/deleted', TWO);
    const menu = harness.routeDebugElement!.injector.get(BulkActionsProvider) as {
      actions: readonly { id: string }[];
    };

    expect(menu.actions.map((action) => action.id)).toEqual(['restore', 'purge']);
    expect(host.querySelector('input[type="checkbox"]')).not.toBeNull();
  });

  it('restores every ticked row, one call each', async () => {
    const { harness, http } = await open('/test-definitions/deleted', '/test-definitions/deleted', TWO);
    const menu = harness.routeDebugElement!.injector.get(BulkActionsProvider) as {
      actions: readonly { id: string }[];
      onAction(action: { id: string }, rows: unknown[]): void;
    };

    menu.onAction({ id: 'restore' } as never, TWO);
    await harness.fixture.whenStable();

    const restores = http.match((req) => req.method === 'PATCH' && req.url.endsWith('/restore'));
    expect(restores.map((request) => request.request.url.split('/').at(-2))).toEqual(['t1', 't2']);
  });

  it('purges every ticked row, one call each', async () => {
    const { harness, http } = await open('/test-definitions/deleted', '/test-definitions/deleted', TWO);
    const menu = harness.routeDebugElement!.injector.get(BulkActionsProvider) as {
      onAction(action: { id: string }, rows: unknown[]): void;
    };

    menu.onAction({ id: 'purge' } as never, TWO);
    await harness.fixture.whenStable();

    const purges = http.match((req) => req.method === 'DELETE' && req.url.endsWith('/hard'));
    expect(purges.map((request) => request.request.url.split('/').at(-2))).toEqual(['t1', 't2']);
  });
});

/** Both screens render at all — the check that catches a template that throws. */
describe('both restore queues render', () => {
  for (const [name, url, path] of [
    ['analyses', '/test-definitions/deleted', '/test-definitions/deleted'],
    ['parameters', '/lab-parameters/deleted', '/lab-parameters/deleted'],
  ] as const) {
    it(`renders the ${name} queue`, async () => {
      const { host } = await open(url, path, []);
      expect(host.querySelector('app-data-table')).not.toBeNull();
    });
  }
});

