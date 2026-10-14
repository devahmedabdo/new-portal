import { DIALOG_DATA, DialogRef } from '@angular/cdk/dialog';
import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideTransloco, Translation, TranslocoLoader } from '@jsverse/transloco';
import { EMPTY, of, Subject } from 'rxjs';
import { describe, expect, it } from 'vitest';

import { provideSpaceUiTesting } from '@space/ui/testing';
import { DeviceFormModal } from './device-form-modal';
import { DevicePullModal } from './device-pull-modal';

/**
 * Do the attendance-device modals actually open?
 *
 * ## Why this exists
 *
 * Because the two failures these screens are most exposed to both happen
 * **while rendering**, and nothing else in the toolchain sees either one:
 *
 * - **`sa-datepicker` defaults to RANGE mode.** The pull modal binds two plain
 *   `yyyy-MM-dd` strings, and without `[range]="false"` the picker reads a
 *   string as `obj[start_date_key()]` — `new Date(undefined)`, an Invalid Date
 *   that throws `NG02100` out of the `DatePipe` the instant the control
 *   renders, and takes the whole dialog with it. `ng build` passes.
 * - **A modal that only ever opens against a live API.** The pull modal probes
 *   the terminal in its constructor, so a mistake in that subscription is
 *   invisible until somebody with a real reader clicks the button.
 *
 * So both modals are constructed the way their buttons construct them, rendered,
 * and asserted to have produced something. Shallow on purpose: that a form
 * exists and reached the DOM, not what is in it.
 */

/** Keys render as themselves; this spec is about the form, not the copy. */
class EchoLoader implements TranslocoLoader {
  getTranslation(): ReturnType<TranslocoLoader['getTranslation']> {
    return of({} as Translation);
  }
}

function open(modal: Type<unknown>, data: unknown) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      provideZonelessChangeDetection(),
      ...provideSpaceUiTesting(),
      provideTransloco({
        config: {
          availableLangs: ['ar', 'en'],
          defaultLang: 'ar',
          reRenderOnLangChange: false,
        },
        loader: EchoLoader,
      }),
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([]),
      { provide: DIALOG_DATA, useValue: data },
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
    ],
  });

  const fixture = TestBed.createComponent(modal);
  fixture.detectChanges();
  return fixture;
}

describe('the attendance device modals render', () => {
  it('the registration form opens, with the pull fields present but idle', () => {
    const fixture = open(DeviceFormModal, { value: 'new' });
    const form = (fixture.componentInstance as any).form;

    expect(form, 'no form').toBeTruthy();
    expect(fixture.nativeElement.querySelector('form'), 'nothing rendered').toBeTruthy();

    // The address half exists as controls from the start — it is hidden by
    // `isPull`, not conditionally built, so a template that shows it cannot
    // bind to a control that was never created.
    for (const name of ['pullProtocol', 'ipAddress', 'port', 'username', 'password']) {
      expect(form.get(name), `${name} missing`).toBeTruthy();
    }

    // A new device is a PUSHING one until somebody says otherwise: the address
    // fields stay hidden and no protocol is sent.
    expect((fixture.componentInstance as any).isPull()).toBe(false);
    expect(form.get('pullProtocol').value).toBe('');
  });

  it('choosing a protocol reveals the address fields', () => {
    const fixture = open(DeviceFormModal, { value: 'new' });
    const component = fixture.componentInstance as any;

    component.form.controls.pullProtocol.setValue('hikvision_isapi');
    fixture.detectChanges();

    expect(component.isPull(), 'the address fields stayed hidden').toBe(true);
    expect(
      fixture.nativeElement.textContent.includes('ipAddress'),
      'the address label did not render',
    ).toBe(true);
  });

  it('the pull modal opens, and its dates survive the range-mode trap', () => {
    const fixture = open(DevicePullModal, { id: 'abc', name: 'Gate 1' });
    const form = (fixture.componentInstance as any).form;

    expect(fixture.nativeElement.querySelector('form'), 'nothing rendered').toBeTruthy();

    // Seeded as `yyyy-MM-dd`, which is the shape the picker emits — a form has
    // to be able to load what it would itself save.
    expect(form.get('from').value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(form.get('to').value).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('the pull modal does not claim a clock problem before the probe answers', () => {
    const component = open(DevicePullModal, { id: 'abc', name: 'Gate 1' })
      .componentInstance as any;

    // The probe request is still in flight under `provideHttpClientTesting`, so
    // there is no skew yet. A `clockIsOut` that defaulted to true would put a
    // red warning on every terminal the moment the dialog opened.
    expect(component.skew()).toBeNull();
    expect(component.clockIsOut()).toBe(false);
  });
});
