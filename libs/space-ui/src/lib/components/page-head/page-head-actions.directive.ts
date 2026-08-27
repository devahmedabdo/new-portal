import { Directive, OnDestroy, TemplateRef, inject } from '@angular/core';

import { PageHeadService } from './page-head.service';

/**
 * Sends a page's action buttons up into the shared page head.
 *
 *   <ng-template pageHeadActions>
 *     <sa-btn (clicked)="renew()">Renew</sa-btn>
 *   </ng-template>
 *
 * `<app-page-head>` is rendered once by the SHELL, above the router outlet, so
 * a routed page is its sibling rather than its child — ordinary content
 * projection cannot reach it. The page registers a `TemplateRef` here instead
 * and the head renders it at the end of its row.
 *
 * Put the template anywhere in the page; it is never rendered where it sits.
 */
@Directive({
  selector: 'ng-template[pageHeadActions]',
})
export class PageHeadActions implements OnDestroy {
  private readonly head = inject(PageHeadService);
  private readonly template = inject<TemplateRef<unknown>>(TemplateRef);

  constructor() {
    this.head.actions.set(this.template);
  }

  /**
   * Only clears if this template is still the one on show.
   *
   * Angular does not guarantee that the outgoing page is destroyed before the
   * incoming one initialises, so a blind reset here would wipe the new page's
   * actions when the order happens to be the other way round.
   */
  ngOnDestroy(): void {
    if (this.head.actions() === this.template) this.head.actions.set(null);
  }
}
