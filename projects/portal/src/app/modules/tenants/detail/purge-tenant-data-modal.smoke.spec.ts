import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { PurgeTenantDataModal } from './purge-tenant-data-modal';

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
      {
        provide: DIALOG_DATA,
        useValue: { tenantId: '0123456789abcdef01234567', code: 'alnoor', name: { ar: 'النور', en: 'Al Noor' } },
      },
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
  const fixture = TestBed.createComponent(PurgeTenantDataModal);
  fixture.detectChanges();
  return fixture;
}

type Modal = {
  confirmCode: { setValue(value: string): void };
  matches(): boolean;
};

describe('the purge-tenant-data modal', () => {
  it('renders', () => {
    const fixture = render();
    expect(fixture.nativeElement.querySelector('sa-control')).not.toBeNull();
  });

  it('arms only once the customer code is typed', () => {
    const fixture = render();
    const modal = fixture.componentInstance as unknown as Modal;

    expect(modal.matches()).toBe(false);
    modal.confirmCode.setValue('alnoo');
    expect(modal.matches()).toBe(false);
    modal.confirmCode.setValue(' ALNOOR ');
    expect(modal.matches()).toBe(true);
  });
});
