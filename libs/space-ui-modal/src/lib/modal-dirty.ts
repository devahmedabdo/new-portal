import { InjectionToken } from '@angular/core';

/**
 * Anything that can report "has unsaved changes". Structural on purpose —
 * your form-store (whatever it's actually called in `space-ui-form`) doesn't
 * need to know about `sa-modal` at all; it just needs a `dirty()` method.
 */
export interface DirtySource {
  dirty(): boolean;
}

/**
 * Optional token. Provide this at the SAME component level as your form-store
 * (e.g. alongside `provideFormStore(...)` in a modal-content component's own
 * `providers`), pointing at that store, so a wrapping `<sa-modal>` picks it up
 * automatically and guards close (X / backdrop / Escape) with a confirm step.
 *
 *   providers: [
 *     ...provideYourFormStore({...}),
 *     { provide: MODAL_DIRTY_SOURCE, useExisting: YourFormStoreProvider },
 *   ],
 *
 * If nothing provides this token, `sa-modal` behaves exactly as before —
 * no dirty-check, no confirm, closes immediately.
 */
export const MODAL_DIRTY_SOURCE = new InjectionToken<DirtySource>('MODAL_DIRTY_SOURCE');