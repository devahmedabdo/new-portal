import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { TenantsApi } from '../data-access/tenants.api';
import { TenantMigration } from '../data-access/tenants.models';
import { TenantFormModal } from '../list/tenant-form-modal';
import { TenantMigrationPanel } from './tenant-migration-panel';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const ID = '0123456789abcdef01234567';

function configure(api: Partial<Record<keyof TenantsApi, unknown>>, dialogValue?: string) {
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
      { provide: TenantsApi, useValue: api },
      ...(dialogValue
        ? [
            { provide: DIALOG_DATA, useValue: { value: dialogValue } },
            { provide: DialogRef, useValue: { disableClose: false, backdropClick: new Subject(), keydownEvents: new Subject(), close: () => undefined, closed: EMPTY } },
          ]
        : []),
    ] as never[],
  });
}

function panel(hosting: 'offline' | undefined, migration: TenantMigration | null, api: Partial<Record<keyof TenantsApi, unknown>> = {}) {
  configure({ migration: () => of({ migration }), ...api });
  const fixture = TestBed.createComponent(TenantMigrationPanel);
  fixture.componentRef.setInput('tenantId', ID);
  fixture.componentRef.setInput('hosting', hosting);
  fixture.detectChanges();
  return fixture;
}

const text = (fixture: { nativeElement: HTMLElement }) => fixture.nativeElement.textContent ?? '';

const COMPLETED: TenantMigration = {
  _id: 'm1',
  laboratoryId: ID,
  state: 'completed',
  expiresAt: '2026-10-21T00:00:00Z',
  apiUrl: 'https://api.example.com',
  appUrl: 'https://lab.example.com',
  completedAt: '2026-10-15T00:00:00Z',
};

describe('moving an offline laboratory online, from the portal', () => {
  it('a reservation offers to issue the key', () => {
    const fixture = panel('offline', null);
    expect(text(fixture)).toContain('portal.tenants.offline.hint');
    expect(text(fixture)).toContain('portal.tenants.offline.issue');
  });

  it('a reservation shows the server setup key: its id, code and name, UTF-8 and base64url', () => {
    configure({ migration: () => of({ migration: null }) });
    const fixture = TestBed.createComponent(TenantMigrationPanel);
    fixture.componentRef.setInput('tenantId', ID);
    fixture.componentRef.setInput('hosting', 'offline');
    fixture.componentRef.setInput('code', 'alnoor');
    fixture.componentRef.setInput('name', { ar: 'معمل النور', en: 'Al Noor' });
    fixture.detectChanges();
    const value = (fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement).value;
    expect(value).toMatch(/^[A-Za-z0-9_-]+$/);
    const json = new TextDecoder().decode(Uint8Array.from(atob(value.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0)));
    expect(JSON.parse(json)).toEqual({ v: 1, id: ID, code: 'alnoor', name: { ar: 'معمل النور', en: 'Al Noor' } });
  });

  it('a laboratory that never ran offline shows nothing', () => {
    expect(text(panel(undefined, null)).trim()).toBe('');
  });

  it('shows the issued key once, with the warning that it will not be shown again', async () => {
    const key = 'eyJ2IjoxfQ';
    const fixture = panel('offline', null, { prepareMigration: () => of({ migration: { ...COMPLETED, state: 'prepared', completedAt: undefined }, key }) });
    const issue = [...fixture.nativeElement.querySelectorAll('sa-btn')].find((b) => b.textContent?.includes('portal.tenants.offline.issue')) as HTMLElement;
    (issue.querySelector('button') as HTMLButtonElement).click();
    await new Promise((resolve) => setTimeout(resolve, 0));
    fixture.detectChanges();
    expect((fixture.nativeElement.querySelector('textarea') as HTMLTextAreaElement).value).toBe(key);
    expect(text(fixture)).toContain('portal.tenants.offline.keyOnce');
    expect(text(fixture)).toContain('portal.tenants.offline.cancel');
  });

  it('a laboratory that has moved keeps the record of it, with nothing left to issue', () => {
    const fixture = panel(undefined, COMPLETED);
    expect(text(fixture)).toContain('portal.tenants.offline.states.completed');
    expect(text(fixture)).not.toContain('portal.tenants.offline.issue');
  });

  it('the reserve form renders, without an owner', () => {
    configure({}, 'reserve');
    const fixture = TestBed.createComponent(TenantFormModal);
    fixture.detectChanges();
    expect(text(fixture)).toContain('portal.tenants.reserve.title');
    expect(text(fixture)).toContain('portal.tenants.reserve.hint');
    expect(text(fixture)).not.toContain('portal.tenants.ownerTitle');
  });
});
