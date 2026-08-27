import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';

import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';
import { Selection } from './selection';

@Component({
  imports: [FormsModule, ReactiveFormsModule, Selection],
  template: `
    <sa-selection id="reactive" type="checkbox" [formControl]="control"></sa-selection>
    <sa-selection
      id="oneway"
      type="checkbox"
      [ngModel]="ticked()"
      [ngModelOptions]="{ standalone: true }"
    ></sa-selection>
    <sa-selection id="display" type="checkbox" [checked]="ticked()"></sa-selection>
  `,
})
class Host {
  readonly control = new FormControl(false);
  readonly ticked = signal(false);
}

/**
 * The rendered tick has to follow whatever drives it — a reactive control, a
 * one-way `[ngModel]`, or the display-only `[checked]`. It used to follow only
 * the last of those, so every form in both apps rendered its switches and
 * checkboxes unticked regardless of the value they held.
 */
describe('sa-selection checked state', () => {
  let fixture: ComponentFixture<Host>;

  const box = (id: string) =>
    fixture.nativeElement.querySelector(`#${id} input`) as HTMLInputElement;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Host);
    await fixture.whenStable();
  });

  it('renders a reactive control that is already true', async () => {
    fixture.componentInstance.control.setValue(true);
    await fixture.whenStable();

    expect(box('reactive').checked).toBe(true);
  });

  it('follows a reactive control back to false', async () => {
    fixture.componentInstance.control.setValue(true);
    await fixture.whenStable();
    fixture.componentInstance.control.setValue(false);
    await fixture.whenStable();

    expect(box('reactive').checked).toBe(false);
  });

  it('follows a one-way ngModel — the select-all case', async () => {
    fixture.componentInstance.ticked.set(true);
    await fixture.whenStable();

    expect(box('oneway').checked).toBe(true);
  });

  it('still honours the display-only checked input', async () => {
    fixture.componentInstance.ticked.set(true);
    await fixture.whenStable();

    expect(box('display').checked).toBe(true);
  });

  it('writes the user toggle back to the control', async () => {
    const input = box('reactive');
    input.checked = true;
    input.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    expect(fixture.componentInstance.control.value).toBe(true);
  });
});
