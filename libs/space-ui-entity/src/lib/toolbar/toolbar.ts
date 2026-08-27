import { NgComponentOutlet } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

// import { findScrollParent } from '@shared/ui/scroll-parent';
import { TooltipDirective, Icon } from '@space-ui/ui';
import { ToolbarItem, ToolbarItemsProvider } from './toolbar-items-provider';



/**
 * General-purpose toolbar (per the Figma new layout): a neutral shell that
 * owns ONLY layout — the control row, the float-on-scroll pill and the
 * back-to-top button. Everything rendered is contributed:
 *
 * - ToolbarItemsProvider (multi): ANY capability provider attaches its
 *   controls via `provideToolbarItem()` — pager/refresh/search come from
 *   provideDataTable, the actions menu from provideBulkActions, the
 *   columns menu from provideColumns, a future form's buttons the same
 *   way. The Toolbar knows none of them by name. Items render in `order`;
 *   slot 'end' items render AFTER the projected content (search sits last).
 * - Projection: page-specific controls (filter menu with its fields,
 *   custom buttons) go between the start and end slots.
 *
 * A bare `<app-toolbar>` with no providers renders only its projection.
 */
@Component({
  selector: 'app-toolbar',
  imports: [TranslocoDirective, Icon, TooltipDirective, NgComponentOutlet],
  templateUrl: './toolbar.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Toolbar {
  /**
   * Floating mode (per Figma): once the page scrolls down, the controls
   * re-anchor as a fixed pill at the bottom of the viewport (the header
   * and its action buttons stay up). One passive scroll listener on the
   * page scroller; the signal only flips on threshold transitions (with
   * hysteresis), and the placeholder keeps its height so the sticky
   * header never jumps.
   */
  readonly floatOnScroll = input<boolean>(false);

  /** Capability-contributed controls, sorted by their `order` hint. */
  private readonly items: readonly ToolbarItem[] = [
    ...(inject(ToolbarItemsProvider, { optional: true }) ?? []),
  ].sort((a, b) => (a.order ?? 0) - (b.order ?? 0));

  protected readonly startItems = this.items.filter((item) => (item.slot ?? 'start') === 'start');
  protected readonly endItems = this.items.filter((item) => item.slot === 'end');

  /** The page scroller — resolved once the float effect attaches. */
  private scroller: HTMLElement | null = null;

  /**
   * Animated placeholder height: collapses to 0 while floating (the
   * sticky header shrinks smoothly) and grows back on return. null =
   * natural height (before any float / after the return settles).
   */


  constructor() {

  }

  /** First control of the floating pill — glide back to the page top. */
  protected scrollToTop(): void {
    this.scroller?.scrollTo({ top: 0, behavior: 'smooth' });
  }


}
