import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TranslocoTestingModule } from '@jsverse/transloco';
import { CacheService } from '@space-core-http';
import { ToastService } from '@space-ui/ui';
import { EMPTY } from 'rxjs';
import { beforeEach, describe, expect, it } from 'vitest';

import { CustomerSuccessApi } from '../data-access/customer-success.api';
import { CS_RENEW_PERIOD } from '../data-access/customer-success.models';
import { RenewForm } from './renew-form';

/**
 * The grace shortcut, which opens the form pre-filled for a short extension.
 *
 * `grace` is a signal input, and the prefill used to run in the constructor —
 * where an input still reads as its declared default. It silently never fired.
 * Nothing failed and nothing logged; the sheet just opened blank. So the thing
 * worth pinning is that the prefill happens *after* the input is bound.
 *
 * Both dependencies are held open rather than resolved: `forkJoin` over two
 * empty streams never emits, the component stays in its loading state, and the
 * template collapses to a spinner. That keeps the spec on the form's state
 * instead of standing up i18n for a dozen controls.
 */
describe('RenewForm — grace prefill', () => {
  let fixture: ComponentFixture<RenewForm>;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [RenewForm, TranslocoTestingModule.forRoot({ langs: { ar: {} } })],
      providers: [
        { provide: CustomerSuccessApi, useValue: { subscription: () => EMPTY } },
        { provide: CacheService, useValue: { get_data: () => EMPTY } },
        { provide: ToastService, useValue: { show: () => undefined } },
      ],
    }).compileComponents();

    fixture = TestBed.createComponent(RenewForm);
    fixture.componentRef.setInput('registerId', 1);
    fixture.componentRef.setInput('registerUuid', 'a-uuid');
  });

  it('opens on a custom window when grace is set', () => {
    fixture.componentRef.setInput('grace', true);
    fixture.detectChanges();

    const value = fixture.componentInstance.form.getRawValue();

    expect(value.period).toBe(CS_RENEW_PERIOD.custom);
    expect(value.end_date).toBe(threeDaysOut());
  });

  it('leaves the period unchosen for an ordinary renewal', () => {
    fixture.componentRef.setInput('grace', false);
    fixture.detectChanges();

    const value = fixture.componentInstance.form.getRawValue();

    expect(value.period).toBeNull();
    expect(value.end_date).toBeNull();
  });

  it('requires an end date once the window is custom', () => {
    fixture.componentRef.setInput('grace', true);
    fixture.detectChanges();

    const endDate = fixture.componentInstance.form.get('end_date')!;

    // The prefill supplies one, so the control is valid — but clearing it has
    // to invalidate, which is what proves the validator was actually added.
    expect(endDate.valid).toBe(true);
    endDate.setValue(null);
    expect(endDate.valid).toBe(false);
  });
});

/** The default grace window, as a `YYYY-MM-DD` string. */
function threeDaysOut(): string {
  const until = new Date();
  until.setDate(until.getDate() + 3);
  return until.toISOString().slice(0, 10);
}
