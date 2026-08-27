/**
 * Form building block — public API.
 *
 * Import everything a form page/modal needs from this barrel:
 *
 *   import {
 *     provideFormStore, FormStore, FormStoreProvider,
 *     Form, FormField, FormSaveBar, StatusField, SwitchField,
 *     unsavedChangesGuard, selectLabelDisplay,
 *   } from '@shared/main/form';
 *
 * One `provideFormStore({ … })` in the page's `providers` declares the whole
 * form — group, load, submit, change-stack display and the (toolbar/footer)
 * save bar; `<form appForm [formGroup]>` renders the load/error/server-error
 * chrome around the page's own form element, and the fields self-serve their
 * display registration from the store. See the docs in `form.ts`.
 */

// ----- store: declare + inject ----------------------------------------------
export {
  provideFormStore, //  declare a page's whole form in `providers`
  FormStore, //         the store class (state + lifecycle + change-stack)
  FormStoreProvider, //  the raw DI token
} from './base/form-store';
export type {
  FormStatus, //         'idle' | 'loading' | 'loaded' | 'saving' | 'error'
  FormChange, //         one human-readable change-stack entry
  FormLoadContext,
  ProvideFormStoreConfig,
} from './base/form-store';

// ----- the form shell + field wrappers --------------------------------------
export { Form } from './form';
export { FormSection } from './form-section';
export { FormField } from './form-field';
export { FormSaveBar } from './form-save-bar';
export { FormFieldRegisterDirective, findControlPath } from './form-field-register.directive';
export type { DisplayWith } from './form-field-register.directive';

// ----- design-system form controls ------------------------------------------
 

// ----- change-stack display registry ----------------------------------------
export {
  FieldDisplayRegistry,
  defaultFormatValue,
  selectLabelDisplay,
  FIELD_DISPLAY_KEYS,
} from './base/field-display';
export type { FieldDisplay } from './base/field-display';

// ----- server (422 / business) error mapping --------------------------------
export { applyServerErrors } from './base/server-errors';

// ----- unsaved-changes leave guard ------------------------------------------
export { unsavedChangesGuard, withUnsavedChangesGuard } from './base/unsaved-changes.guard';
export type { HasFormStore } from './base/unsaved-changes.guard';
