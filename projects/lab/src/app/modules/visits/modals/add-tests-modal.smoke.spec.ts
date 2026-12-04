import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { ApiValidationError } from '@space/core-http';
import { EMPTY, Observable, of, Subject, throwError } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { AddTestsModal } from './add-tests-modal';
import { VisitsApi } from '../data-access/visits.api';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function render(addTests: (visitId: string, tests: string[], collectLater?: string[]) => Observable<unknown>) {
  const close = vi.fn();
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
      { provide: DIALOG_DATA, useValue: { visitId: 'v1', visitCode: 'V-0001', existingTestIds: ['t1'] } },
      {
        provide: DialogRef,
        useValue: {
          disableClose: false,
          backdropClick: new Subject<MouseEvent>(),
          keydownEvents: new Subject<KeyboardEvent>(),
          close,
          closed: EMPTY,
        },
      },
      { provide: VisitsApi, useValue: { addTests } },
    ] as never[],
  });
  const fixture = TestBed.createComponent(AddTestsModal);
  fixture.detectChanges();
  return { fixture, close };
}

type Modal = {
  form: { get(path: string): { setValue(value: unknown): void } | null };
  store: { save(): void };
};

describe('adding tests to a visit', () => {
  it('sends the picked tests for this visit and closes with the new items', () => {
    const addTests = vi.fn(() => of([{ _id: 'i9' }]));
    const { fixture, close } = render(addTests);
    const modal = fixture.componentInstance as unknown as Modal;

    modal.form.get('tests')?.setValue(['t2', 't3']);
    modal.store.save();

    expect(addTests).toHaveBeenCalledWith('v1', ['t2', 't3'], []);
    expect(close).toHaveBeenCalledWith([{ _id: 'i9' }]);
  });

  it('sends the added tests held for later — only ones being added', () => {
    const addTests = vi.fn(() => of([{ _id: 'i9' }]));
    const { fixture } = render(addTests);
    const modal = fixture.componentInstance as unknown as Modal;

    modal.form.get('tests')?.setValue(['t2', 't3']);
    modal.form.get('collectLater')?.setValue(['t3', 't8']);
    modal.store.save();

    expect(addTests).toHaveBeenCalledWith('v1', ['t2', 't3'], ['t3']);
  });

  it('shows the server refusal under the tests picker, not only as a toast', async () => {
    const { fixture, close } = render(() =>
      throwError(() => new ApiValidationError('Tests: already exists', { tests: ['Already on this visit'] })),
    );
    const modal = fixture.componentInstance as unknown as Modal;

    modal.form.get('tests')?.setValue(['t2']);
    modal.store.save();
    await fixture.whenStable();
    fixture.detectChanges();

    const error = (fixture.nativeElement as HTMLElement).querySelector('app-test-picker [data-picker-error]');
    expect(error?.textContent).toContain('Already on this visit');
    expect(close).not.toHaveBeenCalled();
  });
});
