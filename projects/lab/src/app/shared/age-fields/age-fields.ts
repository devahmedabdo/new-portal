import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, inject, input } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';
import { ageAt, dateOfBirthFor, isoDay } from '@lab-shared/reports';
import { Datepicker, SaControl } from '@space/ui';

/** One age box: what was typed, `''` while blank. */
const agePart = (max: number) =>
  new FormControl('', { nonNullable: true, validators: [Validators.min(0), Validators.max(max)] });

/**
 * A patient's age typed as years, months and days — or the date of birth
 * picked instead. Either one fills in the other.
 *
 * What the form holds, and the API stores, is still the date of birth: an age
 * is stale the day after it is typed, and every reference interval is chosen by
 * the age at sampling. So the age boxes are this component's own and never
 * reach the form's value. Typing in them writes the date of birth they stand
 * for, counted back from today; a date written into the control — picked, or
 * loaded with a record — fills them back in.
 *
 * The picker edits the form's `dateOfBirth` control directly, so its required
 * mark and a server error on it show exactly where they did before.
 */
@Component({
  selector: 'app-age-fields',
  templateUrl: './age-fields.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ReactiveFormsModule, TranslocoDirective, SaControl, Datepicker],
})
export class AgeFields implements OnInit {
  /** The form's date of birth — `yyyy-MM-dd`, `''` while unknown. */
  readonly control = input.required<FormControl<string>>();
  readonly required = input(false);

  protected readonly age = new FormGroup({
    years: agePart(150),
    months: agePart(11),
    days: agePart(31),
  });

  /** Nobody is born after today. */
  protected readonly today = isoDay(new Date());

  private readonly destroyRef = inject(DestroyRef);

  ngOnInit(): void {
    const dateOfBirth = this.control();
    // Set while one side writes the other, so the write does not come straight
    // back and overwrite what is still being typed.
    let syncing = false;

    const fill = (value: string | null) => {
      const age = ageAt(value);
      syncing = true;
      this.age.setValue(
        age
          ? { years: String(age.years), months: String(age.months), days: String(age.days) }
          : { years: '', months: '', days: '' },
      );
      syncing = false;
    };

    fill(dateOfBirth.value);
    dateOfBirth.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (!syncing) fill(value);
    });

    this.age.valueChanges.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((typed) => {
      // A box out of range says so under itself, and moves nothing.
      if (syncing || this.age.invalid) return;
      const blank = Object.values(typed).every((value) => !String(value ?? '').trim());
      const born = blank ? null : dateOfBirthFor(typed);
      syncing = true;
      dateOfBirth.setValue(born ? isoDay(born) : '');
      syncing = false;
      dateOfBirth.markAsDirty();
      dateOfBirth.markAsTouched();
    });
  }
}
