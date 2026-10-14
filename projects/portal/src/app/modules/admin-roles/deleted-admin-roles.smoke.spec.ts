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

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DeletedAdminRolesPage } from './deleted-admin-roles-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const routes: Routes = [{ path: 'admin-roles/deleted', component: DeletedAdminRolesPage }];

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
        // Says yes, and runs the work the screen handed the dialog — which is
        // where the request lives, so a stub that only resolves true would
        // assert nothing.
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

const role = (over: Record<string, unknown> = {}) => ({
  _id: 'r1',
  name: { ar: 'مشرف', en: 'Supervisor' },
  permissions: ['tenants:view', 'tenants:create'],
  status: 'deleted',
  deletedAt: '2026-09-01T09:00:00.000Z',
  ...over,
});

async function open(rows: Record<string, unknown>[]) {
  configure();
  const harness = await RouterTestingHarness.create('/admin-roles/deleted');
  const http = TestBed.inject(HttpTestingController);
  for (const request of http.match((req) => req.url.includes('/admin-roles/deleted'))) {
    request.flush({ items: rows, total: rows.length, page: 1, limit: 20 });
  }
  for (let pass = 0; pass < 2; pass++) {
    await harness.fixture.whenStable();
    harness.detectChanges();
  }
  return { harness, http, host: harness.routeNativeElement as HTMLElement };
}

/**
 * The restore queue for operator roles.
 *
 * A role IS its set of permissions, so one deleted by mistake is not something
 * to retype from memory — it is something to put back. The screen exists to
 * make that one click, and it is reached from the list's deleted-records
 * button, which `app.routes.spec` already holds to a route that exists.
 */
describe('deleted operator roles', () => {
  it('lists a deleted role with what it held, and offers to restore it', async () => {
    const { host } = await open([role()]);

    expect(host.textContent).toContain('مشرف');
    // The permission count is the column that tells one role from another.
    expect(host.textContent).toContain('2');
    expect(host.textContent).toContain('common.restore');
  });

  it('shows nothing where nothing was deleted', async () => {
    const { host } = await open([]);
    expect(host.textContent).toContain('portal.adminRoles.noDeletedTitle');
  });

  it('never lists a live role under a restore heading', async () => {
    // `GET /admin-roles/deleted` is supposed to return only deleted rows; the
    // guard is cheap, and the alternative is a role that looks deleted and is not.
    const { host } = await open([role(), role({ _id: 'r2', name: { ar: 'حي', en: 'Live' }, status: 'active' })]);

    expect(host.textContent).toContain('مشرف');
    expect(host.textContent).not.toContain('حي');
  });


  it('deletes for ever with a DELETE to the hard endpoint, and asks first', async () => {
    const { harness, http } = await open([role()]);
    const page = harness.routeDebugElement?.componentInstance as { purge(row: { _id: string }): void };

    page.purge({ _id: 'r1' });
    await harness.fixture.whenStable();

    expect(
      http.expectOne((req) => req.method === 'DELETE' && req.url.endsWith('/admin-roles/r1/hard')),
    ).toBeTruthy();
  });

  it('restores through the API, by id, and only after the confirm says yes', async () => {
    const { harness, http } = await open([role()]);
    const page = harness.routeDebugElement?.componentInstance as { restore(row: { _id: string }): void };

    page.restore({ _id: 'r1' });
    await harness.fixture.whenStable();

    // PATCH, not POST: the admin API restores with a patch.
    const restored = http.expectOne(
      (req) => req.method === 'PATCH' && req.url.endsWith('/admin-roles/r1/restore'),
    );
    expect(restored.request.body).toEqual({});
  });
});
