import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../app.routes';
import { DoctorsApi } from './data-access/doctors.api';
import { DoctorFormModal } from './doctor-form-modal';
import { DoctorsPage } from './doctors-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function configure(extra: unknown[] = []): void {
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
      { provide: PermissionsService, useValue: { has: () => true, hasAny: () => true, hasAll: () => true } },
      { provide: EXPORT_API_CLIENT, useValue: { get: () => of({}), post: () => of({}) } },
      ...extra,
    ] as never[],
  });
}

function dialog(value: string): unknown[] {
  return [
    { provide: DIALOG_DATA, useValue: { value } },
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
  ];
}

type Modal = {
  form: { get(path: string): { setValue(value: unknown): void } | null };
  store: { save(): void };
};

/** The doctors list and its form render, and a save sends what the API takes. */
describe('the doctors screens', () => {
  it('has a route of its own', () => {
    const shell = (routes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    expect(shell.some((route) => route.path === 'doctors')).toBe(true);
  });

  it('renders the list', () => {
    configure();
    const fixture = TestBed.createComponent(DoctorsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement).toBeTruthy();
  });

  for (const value of ['new', '6a0000000000000000000001']) {
    it(`renders the form for ${value === 'new' ? 'a new' : 'an existing'} doctor`, () => {
      configure(dialog(value));
      const fixture = TestBed.createComponent(DoctorFormModal);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('saves the name trimmed and the blanks as null', () => {
    const create = vi.fn(() => of({ _id: 'd1' }));
    configure([...dialog('new'), { provide: DoctorsApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(DoctorFormModal);
    fixture.detectChanges();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('  Dr. Ahmed Ali ');
    modal.form.get('specialty')?.setValue('Cardiology');
    modal.store.save();

    expect(create).toHaveBeenCalledWith({
      name: 'Dr. Ahmed Ali',
      specialty: 'Cardiology',
      phone: null,
      notes: null,
      commissionEnabled: false,
      assistantName: null,
      assistantPhone: null,
      assistantCommissionEnabled: false,
    });
  });

  it('asks for the assistant’s terms only once their commission is on, and sends them', () => {
    const create = vi.fn(() => of({ _id: 'd1' }));
    configure([...dialog('new'), { provide: DoctorsApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(DoctorFormModal);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-doctor-assistant]')).not.toBeNull();
    expect(host.querySelector('[data-assistant-commission]')).toBeNull();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('Dr. Sami');
    modal.form.get('assistantName')?.setValue(' Mona ');
    modal.form.get('assistantCommissionEnabled')?.setValue(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-assistant-commission]')).not.toBeNull();

    modal.form.get('assistantCommissionType')?.setValue('fixed');
    modal.form.get('assistantCommissionValue')?.setValue(10);
    modal.store.save();
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        assistantName: 'Mona',
        assistantCommissionEnabled: true,
        assistantCommissionType: 'fixed',
        assistantCommissionValue: 10,
      }),
    );
  });

  it('asks for a rate only once the commission is on, and sends it', async () => {
    const create = vi.fn(() => of({ _id: 'd1' }));
    configure([...dialog('new'), { provide: DoctorsApi, useValue: { create, get: () => of(null) } }]);
    const fixture = TestBed.createComponent(DoctorFormModal);
    fixture.detectChanges();
    const host = fixture.nativeElement as HTMLElement;
    expect(host.querySelector('[data-doctor-commission]')).not.toBeNull();
    expect(host.querySelector('[data-doctor-commission-rate]')).toBeNull();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('Dr. Sami');
    modal.form.get('commissionEnabled')?.setValue(true);
    fixture.detectChanges();
    expect(host.querySelector('[data-doctor-commission-rate]')).not.toBeNull();

    modal.form.get('commissionRate')?.setValue(3);
    modal.store.save();
    expect(create).toHaveBeenCalledWith(expect.objectContaining({ commissionEnabled: true, commissionRate: 3 }));
  });

  it('shows an existing doctor’s rate when his commission is on', async () => {
    configure([
      ...dialog('d1'),
      { provide: DoctorsApi, useValue: { get: () => of({ _id: 'd1', name: 'Dr. Sami', status: 'active', commissionEnabled: true, commissionRate: 4 }) } },
    ]);
    const fixture = TestBed.createComponent(DoctorFormModal);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect((fixture.nativeElement as HTMLElement).querySelector('[data-doctor-commission-rate]')).not.toBeNull();
  });

  it('has a page of its own for one doctor', () => {
    const shell = (routes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    expect(shell.some((route) => route.path === 'doctors/:id')).toBe(true);
  });
});
