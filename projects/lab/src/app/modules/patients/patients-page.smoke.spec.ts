import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { provideModal } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { of } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { PERM } from '../../core/permissions/perm-keys';
import { PatientRow } from './data-access/patients.models';
import { PatientsPage } from './patients-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

@Component({ template: '' })
class Blank {}

const PATIENT: PatientRow = {
  _id: '6a0000000000000000000021',
  code: 'P-00001',
  name: 'محمد أحمد',
  gender: 'male',
  dateOfBirth: '1990-05-01',
  phone: '01001234567',
  status: 'active',
} as PatientRow;

async function openList(permissions: (key: string) => boolean = () => true) {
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
      provideRouter([
        { path: 'visits', component: Blank },
        { path: 'patients/:id', component: Blank },
      ]),
      ...provideModal(),
      {
        provide: PermissionsService,
        // `*appHasPerm` asks `hasAny` with the keys it was given.
        useValue: {
          has: permissions,
          hasAny: (keys: string[]) => keys.some(permissions),
          hasAll: (keys: string[]) => keys.every(permissions),
        },
      },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
    ] as never[],
  });

  const fixture = TestBed.createComponent(PatientsPage);
  fixture.detectChanges();
  await fixture.whenStable();
  TestBed.inject(HttpTestingController)
    .expectOne((req) => req.url.endsWith('/patients'))
    .flush({ data: [PATIENT], pagination: { total: 1, page: 1, limit: 20, pages: 1 } });
  await fixture.whenStable();
  fixture.detectChanges();
  return fixture;
}

/** The patients list: each name carries a way to that patient's visits. */
describe('the patients list', () => {
  it('opens the visits list filtered to the patient from the button beside the name', async () => {
    const fixture = await openList();
    const host = fixture.nativeElement as HTMLElement;

    const button = host.querySelector<HTMLElement>('[data-row-visits]');
    expect(button).toBeTruthy();
    expect(button!.textContent).toContain('lis.patients.showVisits');

    button!.querySelector('button')!.click();
    await fixture.whenStable();

    // The visits list itself, filtered, and not the patient's page the row opens.
    expect(TestBed.inject(Router).url).toBe(`/visits?f.patient=${PATIENT._id}`);
  });

  it('leaves the button out for someone who cannot see visits', async () => {
    const fixture = await openList((key) => key !== PERM.visitsView);
    const host = fixture.nativeElement as HTMLElement;

    expect(host.textContent).toContain(PATIENT.name);
    expect(host.querySelector('[data-row-visits]')).toBeNull();
  });
});
