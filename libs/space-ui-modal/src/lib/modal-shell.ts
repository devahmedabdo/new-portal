import { DialogRef } from '@angular/cdk/dialog';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  output,
  ViewEncapsulation,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
// import { Btn } from '../btn/btn';
import { Icon, Btn, GLOBAL_ANIMATION_DURATION, Color, SA_MODAL_I18N, Loading } from '@space-ui/ui';
import { DirtySource, MODAL_DIRTY_SOURCE } from './modal-dirty';

/** Width presets (defaults to `md` = the old sa-modal's 560px default). */
export type ModalSize = 'sm' | 'md' | 'lg' | 'xl';

/** Header icon-badge tint. `danger` reads the `error` color scale (tokens name it `error`, not `danger`). */
export type ModalTone = 'default' | 'brand' | 'danger' | 'success' | 'warning';

/**
 * Where/how the modal appears — the ONE thing that must match between
 * `openModal(dialog, Cmp, { variant })` (see modal-open.ts, positions the
 * real `.cdk-overlay-pane`) and `<sa-modal-shell [variant]="...">` (shapes
 * the card itself). Always go through `openModal()`, never hand-roll `panelClass`.
 *
 * - `center` — CDK's own default centering. No panelClass override needed.
 * - `top`    — drops in near the top of the screen instead of vertical-center.
 * - `side`  — docks full-height to the logical end edge (RTL/LTR-aware).
 */
export type ModalVariant = 'center' | 'top' | 'side';

/** panelClass CDK Dialog attaches to `.cdk-overlay-pane` for each non-default variant. Pair with the global CSS in modal-shell.scss. */
/**
 * Backdrop classes for every modal.
 *
 * CDK's own dark class carries the colour; ours is the hook to style or
 * target one. Naming only ours left the backdrop transparent — the base
 * .cdk-overlay-backdrop still faded, it just had nothing to fade — which is
 * why only the confirm dialog, which passes no class at all and so keeps the
 * default, ever looked dimmed.
 */
export const MODAL_BACKDROP_NAME: string[] = ['sa-modal-dialog-backdrop', 'cdk-overlay-dark-backdrop'];
export const MODAL_VARIANT_PANE_CLASS: Partial<Record<ModalVariant, string>> = {
  top: 'sa-modal-top-pane',
  side: 'sa-modal-side-pane',
};

const SIZE_WIDTH: Record<ModalSize, string> = {
  sm: 'w-[min(92vw,400px)]',
  md: 'w-[min(92vw,560px)]',
  lg: 'w-[min(92vw,720px)]',
  xl: 'w-[min(94vw,920px)]',
};

/**
 * `ModalTone` in the terms the shared colour container speaks. Whoever wires
 * the header icon-badge up should render `<sa-tone [color]="…" variant="soft">`
 * rather than hand-writing tints — the light/dark shade pairs live in
 * `TONE_VARIANTS`, not here.
 */
export const MODAL_TONE_COLOR: Record<ModalTone, Color> = {
  default: 'neutral',
  brand: 'primary',
  danger: 'error',
  success: 'success',
  warning: 'warning',
};

/** Card-level (visual) classes per variant — shape, animation. Positioning of the PANE is separate; see {@link MODAL_VARIANT_PANE_CLASS}. */
const VARIANT_CARD: Record<ModalVariant, string> = {
  center: 'sa-modal-pop-in overflow-hidden rounded-2xl',
  top: 'sa-modal-drop-in overflow-hidden rounded-2xl',
  side: 'sa-modal-side-in flex h-full flex-col overflow-hidden rounded-s-2xl',
};

/** Matching exit animation class per variant — see `closeWithMotion`. */
const VARIANT_EXIT: Record<ModalVariant, string> = {
  center: 'sa-modal-pop-out',
  top: 'sa-modal-drop-out',
  side: 'sa-modal-side-out',
};
/** Enter classes to strip before adding the exit class (keeps `classList` clean during the close transition). */
const VARIANT_ENTER: Record<ModalVariant, string> = {
  center: 'sa-modal-pop-in',
  top: 'sa-modal-drop-in',
  side: 'sa-modal-side-in',
};

/**
 * Close a CDK dialog with the matching exit motion for whichever variant is
 * showing, then dispose. Use instead of `dialogRef.close()` directly.
 */
export function closeWithMotion<R>(
  dialogRef: DialogRef<R, unknown>,
  host: HTMLElement,
  result?: R,
): void {
  const card = (host.querySelector('.sa-modal-card') ?? host.firstElementChild) as HTMLElement | null;

  const variant =
    (Object.keys(VARIANT_ENTER) as ModalVariant[]).find((v) =>
      card?.classList.contains(VARIANT_ENTER[v]),
    ) ?? 'center';

  // Fade the backdrop out via CDK's own reference instead of climbing the
  // DOM — robust regardless of overlay nesting/version, and safe with
  // multiple stacked modals (each dialogRef owns its own overlayRef).
  const backdrop = dialogRef.overlayRef.backdropElement;
  backdrop?.classList.remove('cdk-overlay-backdrop-showing');

  if (!card) {
    dialogRef.close(result as R);
    return;
  }

  card.classList.remove(VARIANT_ENTER[variant]);
  card.classList.add(VARIANT_EXIT[variant]);

  // Close exactly when the exit animation actually finishes — no hardcoded
  // duration to keep in sync with the SCSS, and correct even if
  // --animation-speed is overridden per-variant.
  let settled = false;
  const settle = () => {
    if (settled) return;
    settled = true;
    card.removeEventListener('animationend', onAnimationEnd);
    dialogRef.close(result as R);
  };
  const onAnimationEnd = (event: AnimationEvent) => {
    if (event.target === card) settle();
  };
  card.addEventListener('animationend', onAnimationEnd);

  // Safety net: if the animation never fires (display:none ancestor,
  // reduced-motion override, etc.), don't leave the dialog stuck open.
  setTimeout(settle, GLOBAL_ANIMATION_DURATION + 100);
}
/**
 * Standard modal frame for CDK Dialog content components. Replaces the old
 * imperative/Overlay-driven `Modal` (`<sa-modal #ref>`) entirely — this is a
 * pure presentational shell you put INSIDE whatever component you
 * `dialog.open(YourComponent, { data })`. Sizing, backdrop, and positioning
 * are handled by CDK Dialog itself; this component only owns the chrome.
 *
 * - **header** — `title` (required) + optional `subtitle`, optional `icon`
 *   badge tinted by `tone`.
 * - **content** — default slot; gated by `loading`/`error` states.
 * - **footer** — the `[modalFooter]` slot; project your own buttons.
 * - **close** — X button (hide via `dismissible=false`, disable via `busy`).
 * - **dirty-guard** — if something in this component's injector subtree
 *   provides {@link MODAL_DIRTY_SOURCE} (e.g. your form-store), backdrop/
 *   Escape/X all route through a confirm step instead of closing immediately.
 * - **variant** — MUST match whatever variant `openModal()` opened this with
 *   (see {@link ModalVariant}); mismatching the two is a silent visual bug.
 */
@Component({
  selector: 'sa-modal-shell',
  imports: [Btn, Icon,Loading],
  templateUrl: './modal-shell.html',
  styleUrl: './modal-shell.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  encapsulation: ViewEncapsulation.None,
})
export class ModalShell {
  /** Shell chrome copy (loading / error / retry / discard), in the active language. */
  protected readonly lang = inject(SA_MODAL_I18N);

  readonly title = input<string>();
  /** Optional secondary header line (e.g. a reference number). */
  readonly subtitle = input<string>();
  /** Panel width preset. */
  readonly size = input<ModalSize>('md');
  /** Must match the `variant` passed to `openModal()` for this dialog — see {@link ModalVariant}. */
  readonly variant = input<ModalVariant>('center');
  /** Show the built-in loading row in place of the content. */
  readonly loading = input(false);
  /** Error message (or `true` for a generic message) shown in place of the content. */
  readonly error = input<string | boolean | null>(null);
  readonly header = input< boolean>(true);
  /** Add a Retry button to the error state; fires `(retry)`. */
  readonly retryable = input(false);
  /** Hide the close (X) button — e.g. a mandatory step. */
  readonly dismissible = input(true);
  /** Disable closing while a save is in flight. */
  readonly busy = input(false);
  /**
   * Called instead of `window.confirm` when a dirty form tries to close.
   * Override for a nicer in-app confirm dialog; defaults to the browser's
   * native confirm so this works with zero setup.
   */
  readonly confirmClose = input<() => Promise<boolean> | boolean>(() =>
    Promise.resolve(window.confirm(this.lang.discard_changes)),
  );

  /** Emitted when the Retry button (see `retryable`) is pressed. */
  readonly retry = output<void>();

  protected readonly cardClass = computed(
    () =>
      `sa-modal-card ${VARIANT_CARD[this.variant()]} bg-panel shadow-xl ${SIZE_WIDTH[this.size()]}`,
  );

  protected readonly dialogRef = inject(DialogRef);
  private readonly host = inject(ElementRef<HTMLElement>);

  /** Present only when the modal content wraps a form providing {@link MODAL_DIRTY_SOURCE}. */
  private readonly dirtySource = inject(MODAL_DIRTY_SOURCE, {
    optional: true,
  }) as DirtySource | null;

  constructor() {
    // Always route backdrop/Escape through our own close path so the exit
  // animation always plays — regardless of whether this modal wraps a
  // dirty-checkable form. The dirty-confirm step (inside attemptClose)
  // only kicks in when dirtySource is present; everything else about
  // closing (including the motion) is unconditional.
  this.dialogRef.disableClose = true;
  this.dialogRef.backdropClick
    .pipe(takeUntilDestroyed())
    .subscribe(() => this.attemptClose());
  this.dialogRef.keydownEvents
    .pipe(takeUntilDestroyed())
    .subscribe((event) => {
      if (event.key === 'Escape') this.attemptClose();
    });
  }

  /** X button — same leave-guard as backdrop/Escape. */
  protected close(): void {
    this.attemptClose();
  }

  /** Close, but confirm first when the wrapped form has unsaved changes. */
  private attemptClose(): void {
    if (this.busy()) return;
    if (!this.dirtySource?.dirty()) {
      closeWithMotion(this.dialogRef, this.host.nativeElement);
      return;
    }
    void Promise.resolve(this.confirmClose()()).then((ok) => {
      if (ok) closeWithMotion(this.dialogRef, this.host.nativeElement);
    });
  }
}
