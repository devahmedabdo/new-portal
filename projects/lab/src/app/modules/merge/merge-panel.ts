import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslocoDirective } from '@jsverse/transloco';
import { Alert, Btn, Tab, TabContent, Tabs } from '@space/ui';
import { provideModal } from '@space/ui-modal';
import { Subject } from 'rxjs';

import { MergeKind, MergeResult } from './data-access/merge.models';
import { DuplicateGroups } from './duplicate-groups';
import { MergeHistory } from './merge-history';
import { injectOpenMerge, MERGE_DONE, MERGE_KIND } from './merge-kind';

/**
 * Merging one kind of duplicates — the possible duplicates to work through,
 * a merge by hand, and the past merges. Shown on its own page
 * (`/merge/patients`, `/merge/doctors`) and on the Restore page, where a
 * restore's duplicates come from.
 *
 * `kind` is read ONCE, by the lists inside: a host that switches kinds
 * renders a new panel for each (`@for … track kind`).
 */
@Component({
  selector: 'app-merge-panel',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // TabContent: without it `<ng-template tabContent>` is an inert template and the tabs show nothing.
  imports: [TranslocoDirective, Tabs, Tab, TabContent, Alert, Btn, DuplicateGroups, MergeHistory],
  providers: [
    ...provideModal(),
    { provide: MERGE_DONE, useFactory: () => new Subject<MergeResult | 'all'>() },
    { provide: MERGE_KIND, useFactory: () => inject(MergePanel).kind() },
  ],
  template: `
    <ng-container *transloco="let t">
      <div class="grid gap-4" [attr.data-merge-page]="kind()">
        <div class="flex flex-wrap items-start gap-3">
          <sa-alert color="neutral" class="min-w-0 flex-1">{{ t('lis.merge.' + kind() + '.hint') }}</sa-alert>
          <!-- Two records the list cannot pair by name: pick them one by one. -->
          <sa-btn variant="primary" color="warning" icon="merge" (clicked)="byHand()" data-merge-by-hand>
            {{ t('lis.merge.byHand') }}
          </sa-btn>
        </div>

        <!-- In ?tab_url= on its own page only: a host page may keep its own tabs there. -->
        <sa-tabs scroll_class="bg-panel-secondary" [render_if_active]="true" class="relative block">
          <tab [label]="t('lis.merge.tabs.duplicates')" [url]="syncTabs() ? 'duplicates' : undefined">
            <ng-template tabContent>
              <app-duplicate-groups></app-duplicate-groups>
            </ng-template>
          </tab>
          <tab [label]="t('lis.merge.tabs.history')" [url]="syncTabs() ? 'history' : undefined">
            <ng-template tabContent>
              <app-merge-history></app-merge-history>
            </ng-template>
          </tab>
        </sa-tabs>
      </div>
    </ng-container>
  `,
})
export class MergePanel {
  readonly kind = input.required<MergeKind>();
  /** Keep the open tab in `?tab_url=` — off where the host page has tabs of its own. */
  readonly syncTabs = input(true);

  private readonly openMerge = injectOpenMerge();

  /** An empty review: its picker adds each record. */
  protected byHand(): void {
    this.openMerge(this.kind(), []);
  }
}
