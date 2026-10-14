import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Component, provideZonelessChangeDetection, signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl } from '@angular/forms';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { PermissionsService } from '@space/core-permissions';
import { EXPORT_API_CLIENT } from '@space/ui-entity';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it, vi } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { routes } from '../../../app.routes';
import { ObjectId } from '../../../core/models/lis.models';
import { TestPicker } from '../../visits/test-picker/test-picker';
import { TestGroupsApi } from '../data-access/test-catalog.api';
import { TestGroupRow } from '../data-access/test-catalog.models';
import { GroupFormModal } from './group-form-modal';
import { GroupsPage } from './groups-page';

class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

const GROUP: TestGroupRow = {
  _id: '6b0000000000000000000001',
  name: 'Fever profile',
  code: 'TG-00001',
  status: 'active',
  order: 0,
  tests: [
    { _id: 't1', name: 'CBC', code: 'CBC', sampleType: 'blood' },
    { _id: 't2', name: 'Malaria film', code: 'MAL', sampleType: 'blood' },
  ],
} as TestGroupRow;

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

/** A host for the picker, which takes the visit's `tests` control as an input. */
@Component({
  standalone: true,
  imports: [TestPicker],
  template: `<app-test-picker [control]="control" [exclude]="exclude()"></app-test-picker>`,
})
class PickerHost {
  readonly control = new FormControl<ObjectId[]>([], { nonNullable: true });
  readonly exclude = signal<ObjectId[]>([]);
}

/**
 * Test groups: the list, the form, and what the chips do in the visit picker.
 *
 * A group is a SHORTCUT — the tests it holds are added to a visit and priced
 * from the price list one by one — so what matters here is that a group writes
 * ids and that pressing its chip adds exactly the tests not already picked.
 */
describe('the test-group screens', () => {
  it('has a route of its own', () => {
    const shell = (routes.find((route) => route.path === '' && !!route.children))!.children ?? [];
    expect(shell.some((route) => route.path === 'test-groups')).toBe(true);
  });

  it('renders the list', () => {
    configure();
    const fixture = TestBed.createComponent(GroupsPage);
    fixture.detectChanges();
    expect(fixture.nativeElement).toBeTruthy();
  });

  for (const value of ['new', '6b0000000000000000000001']) {
    it(`renders the form for ${value === 'new' ? 'a new' : 'an existing'} group`, () => {
      configure([...dialog(value), { provide: TestGroupsApi, useValue: { get: () => of(GROUP), list: () => EMPTY } }]);
      const fixture = TestBed.createComponent(GroupFormModal);
      fixture.detectChanges();
      expect(fixture.nativeElement).toBeTruthy();
    });
  }

  it('saves the ids the picker wrote, and omits a blank code so the server generates one', () => {
    const create = vi.fn(() => of({ _id: 'g1' }));
    configure([
      ...dialog('new'),
      { provide: TestGroupsApi, useValue: { create, get: () => of(null), list: () => EMPTY } },
    ]);
    const fixture = TestBed.createComponent(GroupFormModal);
    fixture.detectChanges();

    const modal = fixture.componentInstance as unknown as Modal;
    modal.form.get('name')?.setValue('  Fever profile ');
    modal.form.get('tests')?.setValue(['t1', 't2']);
    modal.store.save();

    expect(create).toHaveBeenCalledWith({ name: 'Fever profile', tests: ['t1', 't2'], order: 0 });
  });
});

describe('a group chip in the visit picker', () => {
  function picker() {
    configure([
      {
        provide: TestGroupsApi,
        useValue: { list: () => of({ items: [GROUP] }), get: () => of(GROUP) },
      },
    ]);
    const fixture = TestBed.createComponent(PickerHost);
    fixture.detectChanges();
    return fixture;
  }

  it('adds everything in the group, once, and then offers nothing more', () => {
    const fixture = picker();
    const chip = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('[data-picker-group]');
    expect(chip).toBeTruthy();

    chip!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.control.value).toEqual(['t1', 't2']);

    // Pressing it again adds nothing — and the chip says so.
    chip!.click();
    fixture.detectChanges();
    expect(fixture.componentInstance.control.value).toEqual(['t1', 't2']);
    expect(chip!.disabled).toBe(true);
  });

  it('skips a test the visit already has', () => {
    const fixture = picker();
    fixture.componentInstance.exclude.set(['t1']);
    fixture.detectChanges();

    (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>('[data-picker-group]')!
      .click();
    fixture.detectChanges();
    expect(fixture.componentInstance.control.value).toEqual(['t2']);
  });
});
