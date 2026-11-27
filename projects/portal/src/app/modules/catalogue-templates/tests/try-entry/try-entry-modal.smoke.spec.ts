import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Injector, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { RESULT_ENTRY_BACKEND, ResultEntryBackend, ResultEntryModal } from '@lab-shared/results';
import { ModalService } from '@space/ui-modal';
import { provideSpaceUiTesting } from '@space/ui/testing';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { sampleAgeDays, samplePatientQuery } from './sample-patient';
import { TryEntryModal } from './try-entry-modal';

/**
 * Trying an analysis's entry form from the portal: a sample patient, then the
 * laboratory's own form over the catalogue, as a trial.
 */

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render() {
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
      { provide: DIALOG_DATA, useValue: { test: { _id: 'cbc-1', name: 'CBC', code: 'CBC' } } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close: () => undefined,
          closed: EMPTY,
        },
      },
    ] as never[],
  });
  const opened: { component: unknown; config: { data: unknown; providers: unknown[] } }[] = [];
  TestBed.inject(ModalService).open = ((component: unknown, config: { data: unknown; providers: unknown[] }) => {
    opened.push({ component, config });
    return { closed: EMPTY } as never;
  }) as never;
  const fixture = TestBed.createComponent(TryEntryModal);
  fixture.detectChanges();
  return { fixture, opened, host: fixture.nativeElement as HTMLElement };
}

/** The backend handed to the form, resolved the way the dialog would resolve it. */
function backendOf(config: { providers: unknown[] }): ResultEntryBackend {
  return Injector.create({ providers: config.providers as never[] }).get(RESULT_ENTRY_BACKEND);
}

describe('trying an analysis’s entry form', () => {
  it('renders the sample patient, a woman of 30 to begin with', () => {
    const { host } = render();
    expect(host.querySelector('[data-sample-gender]')).not.toBeNull();
    expect(host.querySelector('[data-sample-age]')).not.toBeNull();
    expect(host.querySelector('[data-sample-pregnant]')).not.toBeNull();
    expect(host.querySelector('[data-sample-trimester]')).toBeNull();
  });

  it('asks about a pregnancy for a woman only, and a trimester only for a pregnancy', () => {
    const { fixture, host } = render();
    const form = fixture.componentInstance as unknown as {
      gender: { set(v: string): void };
      pregnant: { set(v: boolean): void };
    };
    form.pregnant.set(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-sample-trimester]')).not.toBeNull();

    form.gender.set('male');
    fixture.detectChanges();
    expect(host.querySelector('[data-sample-pregnant]')).toBeNull();
    expect(host.querySelector('[data-sample-trimester]')).toBeNull();
  });

  it('opens the laboratory’s form as a trial, over the catalogue’s sheet for that patient', () => {
    const { fixture, host, opened } = render();
    const form = fixture.componentInstance as unknown as { gender: { set(v: string): void }; age: { set(v: number): void } };
    form.gender.set('male');
    form.age.set(45);
    fixture.detectChanges();
    host.querySelector<HTMLElement>('[data-try-entry-open] button')!.click();

    expect(opened).toHaveLength(1);
    expect(opened[0].component).toBe(ResultEntryModal);
    expect(opened[0].config.data).toEqual({ item: { _id: 'cbc-1', test: { name: 'CBC' } } });

    const backend = backendOf(opened[0].config);
    // A trial: nothing behind the form can store a result.
    expect(backend.enter).toBeUndefined();
    expect(backend.previous).toBeUndefined();
    expect(backend.images).toBeUndefined();

    backend.sheet('cbc-1').subscribe();
    const http = TestBed.inject(HttpTestingController);
    const [request] = http.match((req) => req.url.includes('catalogue-templates/tests/cbc-1/entry-sheet'));
    expect(request.request.method).toBe('GET');
    expect(request.request.url).toContain(`gender=male&ageDays=${sampleAgeDays({ age: 45, ageUnit: 'year' })}`);
    expect(request.request.url).not.toContain('pregnant');
  });
});

describe('the sample patient’s age, as the server matches it', () => {
  it('lands "18 years" in the adult band, not with the children', () => {
    // The band starts at 18 × 365.2425 = 6574.365 days, inclusive.
    expect(sampleAgeDays({ age: 18, ageUnit: 'year' })).toBe(6575);
  });

  it('counts months and days', () => {
    expect(sampleAgeDays({ age: 6, ageUnit: 'month' })).toBe(183);
    expect(sampleAgeDays({ age: 10, ageUnit: 'day' })).toBe(10);
    expect(sampleAgeDays({ age: -3, ageUnit: 'day' })).toBe(0);
  });

  it('sends a pregnancy and its trimester for a woman only', () => {
    expect(samplePatientQuery({ gender: 'female', age: 30, ageUnit: 'year', pregnant: true, trimester: 2 }))
      .toBe('gender=female&ageDays=10958&pregnant=true&trimester=2');
    expect(samplePatientQuery({ gender: 'male', age: 30, ageUnit: 'year', pregnant: true, trimester: 2 }))
      .toBe('gender=male&ageDays=10958');
  });
});
