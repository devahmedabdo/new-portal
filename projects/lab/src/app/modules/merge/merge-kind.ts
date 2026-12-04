import { DestroyRef, inject, InjectionToken } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ModalService } from '@space/ui-modal';
import { Subject } from 'rxjs';

import { ObjectId } from '../../core/models/lis.models';
import { MergeKind, MergeResult } from './data-access/merge.models';
import { MergeReviewModal, MergeReviewData } from './merge-review-modal';

/** Which records a merge screen is about — from its route (`/merge/patients`, `/merge/doctors`). */
export const MERGE_KIND = new InjectionToken<MergeKind>('MERGE_KIND');

/** Every merge made on a merge page, so each of its lists can read itself again. */
export const MERGE_DONE = new InjectionToken<Subject<MergeResult | 'all'>>('MERGE_DONE');

/**
 * Opens the review for some records and calls `merged` when a merge went
 * through. Call it in an injection context; the function it returns may be
 * called from anywhere (a row click, a bulk action).
 */
export function injectOpenMerge(): (
  kind: MergeKind,
  ids: readonly ObjectId[],
  merged?: (result: MergeResult) => void,
) => void {
  const modals = inject(ModalService);
  const destroyRef = inject(DestroyRef);
  const done = inject(MERGE_DONE, { optional: true });
  return (kind, ids, merged) => {
    // As wide as the screen: the records sit side by side (the owner, 2026-12-01).
    const ref = modals.open<MergeReviewModal, MergeReviewData, MergeResult | undefined>(
      MergeReviewModal,
      { data: { kind, ids: [...ids] }, maxWidth: '96vw', width: '96vw' },
      'top',
    );
    ref.closed.pipe(takeUntilDestroyed(destroyRef)).subscribe((result) => {
      if (!result) return;
      done?.next(result);
      merged?.(result);
    });
  };
}
