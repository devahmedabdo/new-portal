import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  computed,
  effect,
  inject,
  input,
} from '@angular/core';
import { AbstractControl, FormGroupDirective, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';

import { DisplayWith, findControlPath } from './form-field-register.directive';
import { defaultFormatValue } from './base/field-display';
import { FormStoreProvider } from './base/form-store';

/**
 * Form-engine field wrapper (the change-stack-aware sibling of
 * `shared/main/form/base/form-field`). Renders a label (+ required asterisk), the
 * projected control, and a single error line — the client validator message
 * OR the server (422) `server` error — shown once the control is invalid and
 * touched/dirty. In that state the wrapper takes a DANGER BORDER (`.ff-invalid`).
 *
 * It also REGISTERS the control's display with the page FormStore, so the
 * change-stack reads `Category: Beverages → Coffee`. For id-valued controls
 * (a SelectBox), pass `[displayWith]` to resolve the picked option's label
 * instead of the id.
 *
 *   <app-form-field [control]="form.get('name')" [label]="t('x.fields.name')" required>
 *     <input formControlName="name" class="…" />
 *   </app-form-field>
 *
 *   <app-form-field [control]="form.get('cat_id')" [label]="t('x.fields.category')"
 *                   [displayWith]="categoryLabel">
 *     <app-select-box formControlName="cat_id" … />
 *   </app-form-field>
 */
@Component({
  selector: 'app-form-field',
  imports: [TranslocoDirective],
  templateUrl: './form-field.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormField implements OnDestroy {
  readonly label = input<string>('');
  readonly control = input<AbstractControl | null>(null);
  /**
   * Force the required asterisk on (auto-detected from the `Validators.required`
   * validator otherwise). Bare `required` attribute or `[required]="true"`.
   */
  readonly requiredInput = input<boolean, boolean | ''>(false, {
    alias: 'required',
    transform: (value) => value === '' || value === true,
  });
  /** Explicit change-stack path; auto-resolved from the form when omitted. */
  readonly path = input<string>('');
  /** Custom value → display for the change-stack (e.g. a SelectBox option label). */
  readonly displayWith = input<DisplayWith | null>(null);

  /** Optional — registration is a no-op outside a FormStore page (e.g. modals). */
  private readonly store = inject(FormStoreProvider, { optional: true });
  private readonly formDir = inject(FormGroupDirective, { optional: true });

  private registeredPath: string | null = null;

  protected readonly required = computed(() => {
    if (this.requiredInput()) return true;
    return this.control()?.hasValidator(Validators.required) ?? false;
  });

  /** Invalid AND interacted-with — drives the danger border + error line. */
  protected readonly invalid = computed(() => {
    const control = this.control();
    return !!control && control.invalid && (control.touched || control.dirty);
  });

  protected readonly errorMessage = computed(() => {
    const control = this.control();
    if (!this.invalid() || !control?.errors) return null;

    const errors = control.errors;
    if (typeof errors['server'] === 'string') return { text: errors['server'], key: '' };
    if (errors['required']) return { text: '', key: 'validation.required' };
    if (errors['email']) return { text: '', key: 'validation.email' };
    if (errors['min']) return { text: '', key: 'validation.min' };
    if (errors['max']) return { text: '', key: 'validation.max' };
    if (errors['minlength']) return { text: '', key: 'validation.minlength' };
    if (errors['maxlength']) return { text: '', key: 'validation.maxlength' };
    return { text: '', key: 'validation.invalid' };
  });

  constructor() {
    // Register the control's display with the page FormStore (if any).
    effect(() => {
      const control = this.control();
      const path = this.path() || (control ? this.resolvePath(control) : '');
      if (!this.store || !control || !path) return;

      if (this.registeredPath && this.registeredPath !== path) {
        this.store.unregisterDisplay(this.registeredPath);
      }
      this.registeredPath = path;

      const displayWith = this.displayWith();
      this.store.registerDisplay({
        path,
        label: this.label(),
        formatValue: displayWith ?? defaultFormatValue,
      });
    });
  }

  private resolvePath(control: AbstractControl): string {
    const root = this.formDir?.form ?? this.store?.form;
    if (!root) return '';
    return findControlPath(root, control) ?? '';
  }

  ngOnDestroy(): void {
    if (this.store && this.registeredPath) {
      this.store.unregisterDisplay(this.registeredPath);
    }
  }
}
