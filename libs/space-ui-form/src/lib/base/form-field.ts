import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { AbstractControl, Validators } from '@angular/forms';
import { TranslocoDirective } from '@jsverse/transloco';

/**
 * Field wrapper: label (+ automatic red asterisk when the control has the
 * `required` validator) + projected control + first relevant error.
 * Server (422) errors arrive via the `server` error key (applyServerErrors).
 */
@Component({
  selector: 'app-form-field',
  imports: [TranslocoDirective],
  template: `
    <div class="block" *transloco="let t">
      @if (label()) {
        <span class="mb-1.5 block text-sm font-medium text-ink-strong">
          {{ label() }}@if (required()) {<span class="text-danger"> *</span>}
        </span>
      }
      <ng-content />
      @if (errorMessage(); as message) {
        <span class="mt-1 block text-xs text-danger-text">{{ message.key ? t(message.key) : message.text }}</span>
      }
    </div>
  `,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormField {
  readonly label = input<string>('');
  readonly control = input<AbstractControl | null>(null);

  protected readonly required = computed(() =>
    this.control()?.hasValidator(Validators.required) ?? false,
  );

  protected readonly errorMessage = computed(() => {
    const control = this.control();
    if (!control || !control.touched || !control.errors) return null;

    const errors = control.errors;
    if (typeof errors['server'] === 'string') return { text: errors['server'], key: '' };
    if (errors['required']) return { text: '', key: 'validation.required' };
    if (errors['email']) return { text: '', key: 'validation.email' };
    if (errors['min']) return { text: '', key: 'validation.min' };
    if (errors['max']) return { text: '', key: 'validation.max' };
    if (errors['minlength']) return { text: '', key: 'validation.minlength' };
    return { text: '', key: 'validation.invalid' };
  });
}
