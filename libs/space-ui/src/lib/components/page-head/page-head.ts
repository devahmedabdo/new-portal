import { NgTemplateOutlet } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Breadcrumb } from '../breadcrumb/breadcrumb.component';
import { PageTitle } from '../breadcrumb/page-title.component';

import { PageHeadService } from './page-head.service';

/**
 * The block every page opens with: trail, title, description.
 *
 * Rendered ONCE, by the shell — not by each page. It reads whatever the active
 * route declared through `pageHead({ … })` in its `data`, so a screen's
 * identity lives in the routing file and a new page needs no markup here at
 * all.
 *
 * It renders nothing at all when the route declares no head, so the chrome
 * does not reserve space on a screen that has no title.
 */
@Component({
  selector: 'app-page-head',
  imports: [Breadcrumb, PageTitle, TranslocoDirective, NgTemplateOutlet],
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: { class: 'block empty:hidden' },
  template: `
    @if (head.pageTitle() || head.actions()) {
      <div *transloco="let t" class="mb-4 flex flex-wrap items-end justify-between gap-3">
        <div class="min-w-0">
          @if (head.showBreadcrumb()) {
            <sa-breadcrumb class="mb-1 block text-sm text-ink-secondary"></sa-breadcrumb>
          }
          <sa-page-title></sa-page-title>
          @if (head.descriptionKey(); as key) {
            <p class="mt-1 text-sm text-ink-secondary">{{ t(key) }}</p>
          }
        </div>

        <!-- Whatever the page sent up, at the end of the row. -->
        @if (head.actions(); as actions) {
          <div class="flex flex-wrap items-center gap-2">
            <ng-container *ngTemplateOutlet="actions"></ng-container>
          </div>
        }
      </div>
    }
  `,
})
export class PageHead {
  protected readonly head = inject(PageHeadService);
}
