import { InjectionToken, Provider } from '@angular/core';

/** Width presets for the modal panel. Set `size` to use these; leave it unset and `sa_width` (px) keeps working exactly as before — `size` always wins if both are set. */
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

/** Header icon-badge tint. `danger` maps to the `error` color scale (this workspace's tokens name it `error`, not `danger`). */
export type ModalTone = 'default' | 'brand' | 'danger' | 'success' | 'warning';

export interface ModalConfig {
  header?: boolean;
  footer_class?: string;
  classes?: string;
  center?: boolean;
  sa_width?: number;
  /** Width preset; overrides `sa_width` when set. Unset by default so existing callers using `sa_width` are unaffected. */
  size?: ModalSize;
  has_backdrop?: boolean;
  static_backdrop?: boolean;
  close_with_esc?: boolean;
  /** Show the close (X) button. Distinct from `header` — lets you keep the header text but hide the X (e.g. a mandatory step). */
  dismissible?: boolean;
}

export const MODAL_CONFIG = new InjectionToken<ModalConfig>('MODAL_CONFIG');

export const MODAL_DEFAULTS: ModalConfig = {
  header: true,
  footer_class: '',
  classes: '',
  center: false,
  sa_width: 600,
  has_backdrop: true,
  static_backdrop: false,
  close_with_esc: true,
  dismissible: true,
};

/**
 * NOTE: this is the sa-modal library's `provideModal()` — it only sets global
 * DEFAULT INPUTS (width, backdrop behavior, etc.) for every `<sa-modal>` instance
 * in the injector subtree. It is unrelated to `@shared/main/modal`'s `provideModal()`,
 * which wires up deep-link query-param routing. If you ever import both in the
 * same file, alias one of them (`import { provideModal as provideModalRouting } ...`)
 * to avoid a silent name collision.
 */
export function provideModal(config: Partial<ModalConfig> = {}): Provider[] {
  const merged: ModalConfig = { ...MODAL_DEFAULTS, ...config };
  return [{ provide: MODAL_CONFIG, useValue: merged }];
}
