import { Btn, Icon } from '@space-ui/ui';
import { ConnectedPosition, OverlayModule } from '@angular/cdk/overlay';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { FormStore, FormStoreProvider } from './/base/form-store';
// import { LoadingButtonDirective } from '@shared/ui/loading-button/loading-button.directive';
/** Floating pill: centered above the toolbar (falls back to centered below). */
const CENTERED_POSITIONS: ConnectedPosition[] = [
  {
    originX: 'center',
    originY: 'top',
    overlayX: 'center',
    overlayY: 'bottom',
    offsetY: -10,
  },
  {
    originX: 'center',
    originY: 'bottom',
    overlayX: 'center',
    overlayY: 'top',
    offsetY: 10,
  },
];

/** Fixed in header: a normal dropdown anchored to the count button (start-aligned). */
const ANCHORED_POSITIONS: ConnectedPosition[] = [
  {
    originX: 'start',
    originY: 'bottom',
    overlayX: 'start',
    overlayY: 'top',
    offsetY: 8,
  },
  {
    originX: 'start',
    originY: 'top',
    overlayX: 'start',
    overlayY: 'bottom',
    offsetY: -8,
  },
];

/**
 * The form's save affordance — two render modes from one component:
 *
 *  - `toolbar` (default): a floating bottom-center pill (the Figma
 *    "No changes → Save" popup). Contributed to the page toolbar by
 *    `provideFormStore` and self-serving from `FormStoreProvider`. Shows
 *    "No changes" when clean and, when dirty, the CHANGE-STACK: the count
 *    opens a popover listing every human-readable change (`label:
 *    from → to`) with a per-entry revert and a discard-all, next to Undo
 *    (revert the last change) and Save.
 *  - `embedded`: a plain inline button row for a modal footer
 *    (`[modalFooter]`) — same store, no floating chrome / popover.
 *
 * Host class `contents` so the toolbar lays it out (it manages its own
 * fixed positioning when floating).
 */
@Component({
  selector: 'app-form-save-bar',
  host: { class: 'contents' },
  imports: [OverlayModule, TranslocoDirective, Icon, Btn],
  templateUrl: './form-save-bar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FormSaveBar {
  /** `toolbar` floating pill (default) or `embedded` modal-footer row. */
  readonly mode = input<'toolbar' | 'embedded'>('toolbar');

  protected readonly store = inject(FormStoreProvider) as FormStore<
    unknown,
    unknown
  >;
  protected readonly dirty = computed(() => this.store.dirty());
  protected readonly changes = computed(() => this.store.changes());

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly countBtn = viewChild<ElementRef<HTMLElement>>('countBtn');

  /** Change-stack popover open state (toolbar mode). */
  protected readonly stackOpen = signal(false);

  /**
   * Whether the host toolbar is FLOATING (the fixed bottom pill) vs fixed in
   * the page header — sampled when the popover opens (the float state is
   * settled by then). Drives where the popover anchors.
   */
  private readonly floating = signal(false);

  /** Toggle the popover; sample the toolbar's float state as it opens. */
  protected toggleStack(): void {
    if (!this.stackOpen()) {
      const parent = this.host.nativeElement.parentElement;
      this.floating.set(
        !!parent && getComputedStyle(parent).position === 'fixed',
      );
    }
    this.stackOpen.update((open) => !open);
  }

  /**
   * FLOATING → anchor to the toolbar row (the save bar's parent) and center,
   * so the popover sits centered above the pill. FIXED IN HEADER → anchor to
   * the count button itself, so it drops as a normal, attached dropdown
   * instead of centering across the full-width toolbar.
   */
  protected overlayOrigin(): HTMLElement {
    const parent = this.host.nativeElement.parentElement;
    if (this.floating() && parent) return parent;
    return this.countBtn()?.nativeElement ?? this.host.nativeElement;
  }

  protected overlayPositions(): ConnectedPosition[] {
    return this.floating() ? CENTERED_POSITIONS : ANCHORED_POSITIONS;
  }

  protected revert(path: string): void {
    this.store.revertChange(path);
    if (!this.dirty()) this.stackOpen.set(false);
  }

  protected discardAll(): void {
    this.store.reset();
    this.stackOpen.set(false);
  }
}
