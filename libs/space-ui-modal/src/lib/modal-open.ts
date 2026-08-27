import {
  // ComponentType,
  Dialog,
  DialogConfig,
  DialogRef,
} from '@angular/cdk/dialog';
import {
  MODAL_BACKDROP_NAME,
  MODAL_VARIANT_PANE_CLASS,
  ModalVariant,
} from './modal-shell';

function mergePanelClass(
  base: string | undefined,
  extra: DialogConfig['panelClass'],
): string[] {
  const extras = extra ? (Array.isArray(extra) ? extra : [extra]) : [];
  return base ? [base, ...extras] : extras;
}

/**
 * The ONE way to open an `sa-modal-shell` dialog. Automatically attaches the
 * `panelClass` the chosen `variant` needs on the real `.cdk-overlay-pane`
 * (see `global-modal-panes.scss`) — so the positioning class and the shell's
 * own `[variant]` input can never drift out of sync.
 *
 *   openModal(dialog, NoteModal, { data: { value } })                    // center (default)
 *   openModal(dialog, NoteModal, { data: { value } }, 'top')             // drops from the top
 *   openModal(dialog, NoteModal, { data: { value } }, 'slide')           // docked side sheet
 *
 * You STILL need `[variant]="'top'"` (etc, matching) on `<sa-modal-shell>`
 * inside the component you're opening — this only guarantees the pane's
 * CSS positioning; the shell's own template is a separate file this
 * function has no reach into.
 */
import { Overlay } from '@angular/cdk/overlay';
import { inject } from '@angular/core';
const overlay = inject(Overlay);
export function openModal<T, D = unknown, R = unknown>(
  dialog: Dialog,
  component: any,
  config: DialogConfig<D, DialogRef<R, T>> = {},
  variant: ModalVariant = 'center',
): DialogRef<R, T> {
  const paneClass = MODAL_VARIANT_PANE_CLASS[variant];
  // console.log(paneClass)
  const positionStrategy =
    variant === 'top'
      ? overlay.position().global().centerHorizontally().top('24px')
      : undefined;

  return dialog.open(component, {
    ...config,
    positionStrategy,
    panelClass: mergePanelClass(paneClass, config.panelClass),
    backdropClass: MODAL_BACKDROP_NAME,
  });
}
