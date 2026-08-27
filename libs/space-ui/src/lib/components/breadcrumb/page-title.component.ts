import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';

import { BreadcrumbProvider } from './breadcrumb.provider';

/**
 * The page's `<h1>`, taken from the same source as the last breadcrumb so the
 * two can never disagree. A page that sets `dynamicLabel` (an entity detail
 * screen naming its record) gets that here too.
 *
 * Renders nothing when no `BreadcrumbProvider` is in scope — a page without a
 * declared trail has no title to show, and an empty heading would still take
 * up its line.
 */
@Component({
  selector: 'sa-page-title',
  template: `
    @if (pageTitle(); as title) {
      <h1 *transloco="let t" class="text-2xl font-semibold">{{ t(title) }}</h1>
    }
  `,
  imports: [TranslocoDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PageTitle {
  private readonly breadcrumb = inject(BreadcrumbProvider, { optional: true });

  protected readonly pageTitle = this.breadcrumb?.pageTitle ?? signal(null);
}
