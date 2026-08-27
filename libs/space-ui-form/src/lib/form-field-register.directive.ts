import { Directive, OnDestroy, effect, inject, input } from '@angular/core';
import { AbstractControl, FormGroupDirective } from '@angular/forms';

import { defaultFormatValue } from './base/field-display';
import { FormStoreProvider } from './base/form-store';

/**
 * How a control's value becomes its change-stack display. SelectBox-style
 * controls hold an id but show a label — pass a `displayWith` that maps the
 * current value (and the picked option, if captured) to its human text.
 */
export type DisplayWith = (value: unknown) => string;

/**
 * Registers ONE reactive control's display (`{ path, label, formatValue }`)
 * with the page FormStore, so the change-stack reads `Category: Beverages →
 * Coffee` instead of `cat_id: 4 → 7`. Used internally by `<app-form-field>`,
 * and standalone for controls rendered outside a form-field:
 *
 *   <app-select-box formControlName="cat_id"
 *     [appFormFieldRegister]="form.get('cat_id')"
 *     [path]="'cat_id'" [label]="t('x.fields.category')"
 *     [displayWith]="categoryLabel" />
 *
 * The path is resolved automatically from the control's position in the form
 * when not given; pass it explicitly for nested/array controls.
 */
@Directive({ selector: '[appFormFieldRegister]' })
export class FormFieldRegisterDirective implements OnDestroy {
  /** The control to register (e.g. `form.get('name')`). */
  readonly control = input.required<AbstractControl | null>({ alias: 'appFormFieldRegister' });
  /** Translated field label shown on the change-stack. */
  readonly label = input<string>('');
  /** Explicit dotted path; auto-resolved from the form when omitted. */
  readonly path = input<string>('');
  /** Custom value → display (e.g. resolve a SelectBox option label). */
  readonly displayWith = input<DisplayWith | null>(null);

  /** Optional — the directive is a no-op outside a FormStore page. */
  private readonly store = inject(FormStoreProvider, { optional: true });
  private readonly formDir = inject(FormGroupDirective, { optional: true });

  private registeredPath: string | null = null;

  constructor() {
    effect(() => {
      const control = this.control();
      const path = this.path() || (control ? this.resolvePath(control) : '');
      if (!this.store || !control || !path) return;

      // Re-register if the path changed (the previous one stays orphaned only
      // if a different control reuses it — harmless, it gets overwritten).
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

  /** Walk the form tree to find this control's dotted path. */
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

/** Depth-first search for a control's dotted path inside a (possibly nested) form. */
export function findControlPath(
  node: AbstractControl,
  target: AbstractControl,
  prefix = '',
): string | null {
  const controls = (node as unknown as { controls?: Record<string, AbstractControl> | AbstractControl[] })
    .controls;
  if (!controls) return null;
  const entries = Array.isArray(controls)
    ? controls.map((child, i) => [String(i), child] as const)
    : Object.entries(controls);
  for (const [key, child] of entries) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child === target) return path;
    const nested = findControlPath(child, target, path);
    if (nested) return nested;
  }
  return null;
}
