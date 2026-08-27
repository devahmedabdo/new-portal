import { AbstractControl, FormGroup } from '@angular/forms';

import { ApiValidationError } from '@space-core-http';

/**
 * Map a Laravel 422 payload onto reactive form controls. Keys may be
 * nested (`items.0.qty`) — dots are followed through nested groups/arrays.
 * Unmatched keys land on the form group itself (shown as a form-level error).
 */
export function applyServerErrors(form: FormGroup, error: ApiValidationError): void {
  const unmatched: string[] = [];

  for (const [key, messages] of Object.entries(error.errors)) {
    const control = resolveControl(form, key);
    if (control) {
      control.setErrors({ ...control.errors, server: messages[0] });
      control.markAsTouched();
    } else {
      unmatched.push(...messages);
    }
  }

  if (unmatched.length > 0) {
    form.setErrors({ ...form.errors, server: unmatched[0] });
  }
}

function resolveControl(form: FormGroup, key: string): AbstractControl | null {
  return form.get(key.split('.')) ?? form.get(key);
}
