import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  computed,
  inject,
  input,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { FormStatus, FormStore, FormStoreProvider } from './base/form-store';
import { Alert, Loading, Error  } from '@space-ui/ui';

/**
 * The form's structural shell — the form analogue of `<app-data-table>`. It is a
 * directive-component that sits ON the page's own `<form>` element (`form[appForm]`)
 * and self-serves the load lifecycle from the page `FormStore` (declared by
 * `provideFormStore`): a spinner while the edit row loads, an illustrated error +
 * retry when the load fails, and — once ready — the form fields (projected via
 * `<ng-content>`) topped by the form-level server-error banner (`store.serverError()`:
 * a 500, an unmatched 422 key, or a business error).
 *
 * Living on the `<form>` itself (rather than wrapping it) keeps the reactive
 * `formControlName` bindings resolving their `FormGroupDirective` natively — the
 * `[formGroup]` directive is a sibling on the SAME element, so it is a real
 * injector ancestor of the projected fields. One real `<form>` element, no
 * wrapper.
 *
 * The save affordance is separate by design: full pages get the floating
 * `FormSaveBar` in the toolbar (contributed by `provideFormStore`); modals place
 * `<app-form-save-bar mode="embedded">` in the modal footer slot.
 *
 *   <form appForm [formGroup]="store.form" class="grid gap-4">
 *     <app-form-field [control]="form.get('name')" [label]="t('x.fields.name')" required>
 *       <input formControlName="name" … />
 *     </app-form-field>
 *   </form>
 *
 * Explicit inputs override the store for standalone use (no `provideFormStore`),
 * mirroring `<app-data-table>`.
 */
@Component({
  selector: 'form[appForm]',
  templateUrl: './form.html',
  imports: [TranslocoDirective, Alert, Loading, Error],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Form {
  /** Optional — the form is usable standalone (inputs below) without a store. */
  private readonly store = inject(FormStoreProvider, {
    optional: true,
  }) as FormStore<unknown, unknown> | null;

  /** Lifecycle override (standalone). Else the store's status drives the state. */
  readonly status = input<FormStatus | null>(null);
  /** Form-level error override (standalone). Else `store.serverError()`. */
  readonly serverError = input<string | null>(null);
  /** Suppress the built-in server-error banner (the page renders its own channel). */
  readonly hideServerError = input(false);

  protected readonly state = computed<FormStatus>(
    () => this.status() ?? this.store?.status() ?? 'idle',
  );
  protected readonly error = computed(
    () => this.serverError() ?? this.store?.serverError() ?? null,
  );
  protected readonly showServerError = computed(
    () => !this.hideServerError() && !!this.error(),
  );

  /** Error-state retry: re-run the edit-row fetch (no-op for create forms). */
  protected retry(): void {
    this.store?.reload();
  }

  constructor() {
    // Browser-level leave guard: warn on tab close / refresh / external
    // navigation while the form has unsaved changes (the SPA router uses the
    // `unsavedChangesGuard` CanDeactivate instead — this covers everything the
    // router can't intercept). The native prompt copy is fixed by the browser.
    const onBeforeUnload = (event: BeforeUnloadEvent): void => {
      if (!this.store?.dirty()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    inject(DestroyRef).onDestroy(() =>
      window.removeEventListener('beforeunload', onBeforeUnload),
    );
  }
}
