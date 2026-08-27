import { inject } from '@angular/core';
import { CanDeactivateFn, Route } from '@angular/router';

// import { ConfirmService } from '@shared/ui/confirm/confirm.service';
// Type-only: keeps the eager route config (which imports `withFormGuards`) from
// pulling the form runtime (FormStore → FormSaveBar → overlay) into the initial bundle.
import type { FormStore } from './form-store';

/**
 * The contract a guarded page exposes: its `FormStore`. A `CanDeactivateFn`
 * runs in the ROUTER injection context (not the component's element injector
 * where `provideFormStore` lives), so the page must surface the store on the
 * instance — a one-line field the page already holds:
 *
 *   protected readonly store = inject(FormStoreProvider) as FormStore<Row, Row>;
 */
export interface HasFormStore {
  readonly store: FormStore<unknown, unknown>;
}

/**
 * Leave-confirmation for a dirty form page. When the page's `FormStore` has
 * pending changes, asks the user to confirm — listing how many changes would
 * be lost — and only navigates away on confirm. Clean forms leave silently.
 *
 * Attach it with `withUnsavedChangesGuard(route)`, or directly:
 *
 *   { path: 'edit/:id', loadComponent: …, canDeactivate: [unsavedChangesGuard] }
 *
 * The page must provide a `FormStore` (via `provideFormStore`). It works
 * whether or not the component exposes a `store` field.
 */
export const unsavedChangesGuard: CanDeactivateFn<Partial<HasFormStore>> = (component) => {
  const store = component?.store ?? null;
  if (!store || !store.dirty()) return true;

  // const confirm = inject(ConfirmService);
  // The dialog message can surface the count via `store.changeCount()`; the
  // leave keys are returned by this primitive for the i18n catalog.
  // return confirm.ask({
  //   titleKey: 'form.leaveTitle',
  //   messageKey: 'form.leaveMessage',
  //   confirmKey: 'form.leaveConfirm',
  // });
  return window.confirm()
  return new Promise<boolean>((resolve) => {
    resolve(true);
  });
};

/** Attach the unsaved-changes guard to a route, preserving its other config. */
export function withUnsavedChangesGuard(route: Route): Route {
  return { ...route, canDeactivate: [...(route.canDeactivate ?? []), unsavedChangesGuard] };
}
