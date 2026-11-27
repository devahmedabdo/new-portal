import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, forwardRef, inject, Injector, input, AfterContentInit, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AbstractControl, ControlValueAccessor, NG_VALUE_ACCESSOR, NgControl } from '@angular/forms';
import { TranslocoPipe } from '@jsverse/transloco';
import { ControlError, ControlLabel } from '@space/ui';

/**
 * A short list chosen with one tap: every option a button, the chosen one
 * filled — a radio group that is quicker than opening a select, for a list
 * small enough to show whole (a dozen at most; a country is still a select).
 *
 * The options are VALUES, and each one's words are `labelPrefix` + the value in
 * the app's bundle — so the list is a constant, never rebuilt per language.
 *
 * A form control like any other (`formControlName`, `[formControl]`): it
 * writes the option's value, prints the control's error under itself (the
 * client's `required`, or the server's 422 parked on the control), and with
 * `clearable` a second tap on the chosen option clears it to `null` — for a
 * field where "not said" is an answer. The arrow keys move the choice, as in a
 * radio group, and follow the reading direction.
 */
@Component({
  selector: 'app-choice-chips',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [ControlLabel, ControlError, TranslocoPipe],
  providers: [{ provide: NG_VALUE_ACCESSOR, useExisting: forwardRef(() => ChoiceChips), multi: true }],
  host: { class: 'grid gap-2 content-start' },
  template: `
    @if (label()) {
      <control-label [label]="label()" [hint]="hint()" [tooltip]="tooltip()" [required]="required()" />
    }
    <div role="radiogroup" class="flex flex-wrap gap-2" [attr.aria-label]="label() || null" [attr.aria-required]="required() || null">
      @for (option of options(); track option; let i = $index) {
        <button
          type="button"
          role="radio"
          class="inline-flex min-h-9 items-center rounded-full border px-3 py-1 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary-500 disabled:cursor-not-allowed disabled:opacity-60"
          [class]="value() === option
            ? 'border-primary-500 bg-primary-500 text-white'
            : 'border-edge bg-panel text-ink-secondary hover:border-primary-300 hover:text-ink'"
          [attr.aria-checked]="value() === option"
          [attr.data-choice]="option"
          [tabIndex]="tabIndexOf(i)"
          [disabled]="disabled()"
          (click)="pick(option)"
          (keydown)="move($event, i)"
          (blur)="onTouched()"
        >
          {{ labelPrefix() + option | transloco }}
        </button>
      }
    </div>
    @if (control(); as c) {
      @if (c.invalid && (c.touched || c.errors?.['server'])) {
        <control-error [control]="c" />
      }
    }
  `,
})
export class ChoiceChips implements ControlValueAccessor, AfterContentInit {
  readonly options = input.required<readonly string[]>();
  /** Where the options' words live: `'portal.prospects.roles.'` + the value. */
  readonly labelPrefix = input.required<string>();
  readonly label = input<string>();
  /** A short aside beside the label. */
  readonly hint = input<string>();
  /** A full sentence, behind an info icon beside the label. */
  readonly tooltip = input<string>();
  readonly required = input(false);
  /** A second tap on the chosen option clears it to `null`. */
  readonly clearable = input(false);

  protected readonly value = signal<string | null>(null);
  protected readonly disabled = signal(false);
  protected readonly control = signal<AbstractControl | null>(null);

  private readonly injector = inject(Injector);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly destroyRef = inject(DestroyRef);
  private onChange: (value: string | null) => void = () => {};
  protected onTouched: () => void = () => {};

  ngAfterContentInit(): void {
    // Read here, not injected — this component IS the control's value accessor — and not in
    // ngOnInit: a component's hooks run before those of the formControlName on its element,
    // which only then attaches the control.
    const control = this.injector.get(NgControl, null, { self: true })?.control ?? null;
    this.control.set(control);
    // Zoneless: a 422 parked on the control, or a submit marking it touched, notifies nothing by itself.
    control?.events.pipe(takeUntilDestroyed(this.destroyRef)).subscribe(() => this.cdr.markForCheck());
  }

  protected pick(value: string): void {
    if (this.disabled()) return;
    const next = this.clearable() && this.value() === value ? null : value;
    this.value.set(next);
    this.onChange(next);
    this.onTouched();
  }

  /** The chosen option is the one Tab reaches; with none chosen, the first. */
  protected tabIndexOf(i: number): number {
    const chosen = this.options().findIndex((o) => o === this.value());
    return (chosen === -1 ? i === 0 : i === chosen) ? 0 : -1;
  }

  protected move(event: KeyboardEvent, i: number): void {
    const button = event.currentTarget as HTMLElement;
    const rtl = getComputedStyle(button).direction === 'rtl';
    const n = this.options().length;
    const step: Record<string, number> = {
      ArrowDown: 1,
      ArrowUp: -1,
      ArrowRight: rtl ? -1 : 1,
      ArrowLeft: rtl ? 1 : -1,
    };
    let next: number;
    if (event.key in step) next = (i + step[event.key] + n) % n;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = n - 1;
    else return;
    event.preventDefault();
    const value = this.options()[next];
    if (value !== this.value()) {
      this.value.set(value);
      this.onChange(value);
    }
    button.parentElement?.querySelectorAll<HTMLButtonElement>('button[role="radio"]')[next]?.focus();
  }

  writeValue(value: unknown): void {
    this.value.set(value === null || value === undefined || value === '' ? null : String(value));
  }

  registerOnChange(fn: (value: string | null) => void): void {
    this.onChange = fn;
  }

  registerOnTouched(fn: () => void): void {
    this.onTouched = fn;
  }

  setDisabledState(disabled: boolean): void {
    this.disabled.set(disabled);
  }
}
