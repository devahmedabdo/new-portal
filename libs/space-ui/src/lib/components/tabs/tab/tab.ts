import { Component, Directive, TemplateRef, computed, contentChild, input, viewChild } from '@angular/core';

/**
 * Marks a tab's content as lazy.
 *
 *   <tab label="Bills">
 *     <ng-template tabContent>
 *       <app-bills-tab></app-bills-tab>
 *     </ng-template>
 *   </tab>
 *
 * Without it the content is projected, and projected content is created with
 * the `<tab>` host — even though `<ng-template>` decides where it is *shown*.
 * For a panel that fetches on construction that means every tab's request
 * fires on page load. A template written HERE, in the caller's own view, is
 * not created until the tab is actually rendered.
 */
@Directive({
  selector: '[tabContent]',
})
export class TabContent {}

@Component({
  selector: 'tab',
  template: `<ng-template #projected><ng-content></ng-content></ng-template>`,
})
export class Tab {
  label = input<string>('');
  classes = input<string>('');
  badge = input<string | number>('');
  url = input<string>();

  /**
   * Queried by the directive, not by `TemplateRef` alone: tab content often
   * contains templates of its own — a data table's `#rowTpl`, for one — and a
   * bare `contentChild(TemplateRef)` would grab whichever came first.
   */
  private readonly lazy = contentChild(TabContent, { read: TemplateRef });
  private readonly projected = viewChild<TemplateRef<null>>('projected');

  /** The lazy template when the caller wrote one, the projected content otherwise. */
  readonly content = computed(() => this.lazy() ?? this.projected());
}
