import { Component } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { Btn } from './btn';
import { SaControl } from '../sa-control/sa-control';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

/**
 * `[disabled]="form.invalid"` on a modal's submit button.
 *
 * `form.invalid` is a plain getter, not a signal, and these apps run zoneless —
 * so nothing about a control changing value tells Angular to re-evaluate it.
 * It only works because a value accessor's own DOM listener marks its view
 * dirty and `markForCheck` walks up to the host. That is a load-bearing detail
 * with no visible symptom when it breaks: the button simply stays disabled and
 * the dialog cannot be submitted.
 */
@Component({
  imports: [ReactiveFormsModule, SaControl, Btn],
  template: `
    <form [formGroup]="form">
      <sa-control formControlName="comment" label="comment"></sa-control>
    </form>
    <sa-btn [disabled]="form.invalid">submit</sa-btn>
  `,
})
class Host {
  readonly form = new FormGroup({
    comment: new FormControl('', Validators.required),
  });
}

describe('Btn — disabled by form validity', () => {
  let fixture: ComponentFixture<Host>;

  const submitButton = (): HTMLButtonElement =>
    fixture.nativeElement.querySelector('sa-btn button');

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Host);
  });

  it('starts disabled while a required field is empty', async () => {
    await fixture.whenStable();

    expect(submitButton().disabled).toBe(true);
  });

  it('enables when typing satisfies the control', async () => {
    await fixture.whenStable();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.value = 'a note';
    // The real path: the accessor's own listener is what marks the view dirty.
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(submitButton().disabled).toBe(false);
  });

  it('disables again when the field is cleared', async () => {
    await fixture.whenStable();

    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    input.value = 'a note';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    input.value = '';
    input.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    expect(submitButton().disabled).toBe(true);
  });
});
