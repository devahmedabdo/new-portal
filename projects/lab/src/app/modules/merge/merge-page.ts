import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { ActivatedRoute } from '@angular/router';

import { MergeKind } from './data-access/merge.models';
import { MergePanel } from './merge-panel';

/**
 * Duplicate patients (`/merge/patients`) or doctors (`/merge/doctors`) — the
 * owner, 2026-12-01. Which of the two comes from the route; the screen itself
 * is `MergePanel`, which the Restore page shows too.
 */
@Component({
  selector: 'app-merge-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MergePanel],
  template: `<app-merge-panel [kind]="kind"></app-merge-panel>`,
})
export class MergePage {
  protected readonly kind = (inject(ActivatedRoute).snapshot.data['mergeKind'] ?? 'patients') as MergeKind;
}
