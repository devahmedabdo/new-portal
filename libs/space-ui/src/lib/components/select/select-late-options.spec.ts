import { Component, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { FormControl, ReactiveFormsModule } from '@angular/forms';

import { Option } from './components/option/option';
import { Select } from './select';
import { provideSpaceUiTesting } from '../../../testing/provide-space-ui-testing';

/**
 * A value written before the options exist.
 *
 * This is the ordinary case for any select fed from the server: the control is
 * patched from one response while the option list arrives from another, and
 * whichever lands first, `writeValue` runs during directive setup — before the
 * `<sa-option>` content children have been created. It filtered an empty list,
 * found nothing, and left `selected` empty forever, because nothing recomputed
 * when the options finally showed up. The control held a real value and the
 * trigger showed the placeholder.
 */
@Component({
  imports: [ReactiveFormsModule, Select, Option],
  template: `
    <sa-select [formControl]="control">
      @for (plan of plans(); track plan.id) {
        <sa-option [value]="plan.id" [label]="plan.name"></sa-option>
      }
    </sa-select>
  `,
})
class Host {
  readonly control = new FormControl<number | null>(24);
  readonly plans = signal<{ id: number; name: string }[]>([]);
}

describe('Select — options that arrive after the value', () => {
  let fixture: ComponentFixture<Host>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [Host],
      providers: [provideSpaceUiTesting()],
    }).compileComponents();

    fixture = TestBed.createComponent(Host);
  });

  it('resolves the label once the options arrive', async () => {
    await fixture.whenStable();

    // Nothing to match against yet.
    expect(fixture.nativeElement.textContent).not.toContain('باقة المتقدمة');

    fixture.componentInstance.plans.set([
      { id: 24, name: 'باقة المتقدمة تشمل 5 فروع' },
      { id: 25, name: 'باقة الأساسية' },
    ]);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('باقة المتقدمة تشمل 5 فروع');
  });

  it('keeps a label that already resolved when the list narrows', async () => {
    fixture.componentInstance.plans.set([
      { id: 24, name: 'باقة المتقدمة تشمل 5 فروع' },
      { id: 25, name: 'باقة الأساسية' },
    ]);
    await fixture.whenStable();

    // A server search replaces the list with one that no longer holds the
    // chosen plan. The control still carries 24, so the trigger must not go
    // blank — that would read as the choice having been lost.
    fixture.componentInstance.plans.set([{ id: 25, name: 'باقة الأساسية' }]);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('باقة المتقدمة تشمل 5 فروع');
  });

  it('shows nothing for a value no option ever matches', async () => {
    fixture.componentInstance.control.setValue(999);
    fixture.componentInstance.plans.set([{ id: 24, name: 'باقة المتقدمة تشمل 5 فروع' }]);
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).not.toContain('باقة المتقدمة');
  });
});
