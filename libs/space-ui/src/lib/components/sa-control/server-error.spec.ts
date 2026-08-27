import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { Uploader } from '../uploader/uploader';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { SaControl } from './sa-control';

@Component({
  imports: [ReactiveFormsModule, SaControl],
  template: `
    <form [formGroup]="form">
      <sa-control formControlName="email" label="Email"></sa-control>
    </form>
  `,
})
class Host {
  readonly form = new FormGroup({
    email: new FormControl('', [Validators.required]),
  });
}

/**
 * Two things this guards, both of which were broken:
 *
 * `<sa-control>` overrode `ngAfterContentInit` without calling `super`, so it
 * never resolved the control it was bound to and its error block — gated on
 * that reference — could not render anything at all.
 *
 * And the apps are zoneless, so a control mutated outside a template (which is
 * exactly what mapping a 422 onto a form does) only repaints if something
 * notifies Angular that it changed.
 */
describe('sa-control error display', () => {
  let fixture: ComponentFixture<Host>;
  let email: FormControl;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
    email = fixture.componentInstance.form.get('email') as FormControl;
  });

  it('renders a client-side validator message once the field is touched', async () => {
    email.markAsTouched();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('هذا الحقل مطلوب');
  });

  it('renders a server message set after the last check', async () => {
    email.setErrors({ server: 'The email field is required.' });
    email.markAsTouched();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('The email field is required.');
  });

  it('prefers the server sentence over the mapped validator message', async () => {
    email.setErrors({ required: true, server: 'That address is already taken.' });
    email.markAsTouched();
    await fixture.whenStable();

    const text = fixture.nativeElement.textContent;
    expect(text).toContain('That address is already taken.');
    expect(text).not.toContain('هذا الحقل مطلوب');
  });
});

@Component({
  imports: [ReactiveFormsModule, Uploader],
  template: `
    <form [formGroup]="form">
      <sa-uploader formControlName="receipt" label="Receipt"></sa-uploader>
    </form>
  `,
})
class OnPushHost {
  readonly form = new FormGroup({ receipt: new FormControl<File | null>(null) });
}

/**
 * `<sa-uploader>` is OnPush, so a global change-detection pass skips it unless
 * something marks it dirty. That is the case the control's own event
 * subscription exists for — without it a mapped 422 sits on the control and
 * the view never repaints.
 */
describe('OnPush control error display', () => {
  it('renders a server message on an OnPush control', async () => {
    await TestBed.configureTestingModule({
      imports: [OnPushHost],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    const fixture = TestBed.createComponent(OnPushHost);
    await fixture.whenStable();

    const receipt = fixture.componentInstance.form.get('receipt')!;
    receipt.setErrors({ server: 'The receipt must be a file.' });
    receipt.markAsTouched();
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('The receipt must be a file.');
  });
});
