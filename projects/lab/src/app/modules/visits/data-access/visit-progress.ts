import { isAbnormalFlag } from '../../../core/models/lis.enums';
import { ObjectId } from '../../../core/models/lis.models';
import { VisitItem } from './visits.models';

/** How far a visit's tests have got — the counts the workspace header shows. */
export interface VisitProgress {
  /** Still `pending`: nothing can happen until the sample is drawn. */
  awaitingSample: number;
  /** The sample is in, no result yet. */
  awaitingResult: number;
  /** Entered, not signed off. */
  awaitingVerification: number;
  verified: number;
}

export function visitProgress(items: readonly VisitItem[]): VisitProgress {
  const progress: VisitProgress = {
    awaitingSample: 0,
    awaitingResult: 0,
    awaitingVerification: 0,
    verified: 0,
  };
  for (const item of items) {
    switch (item.status) {
      case 'pending':
        progress.awaitingSample++;
        break;
      case 'sample_collected':
      case 'in_progress':
        progress.awaitingResult++;
        break;
      case 'resulted':
        progress.awaitingVerification++;
        break;
      case 'verified':
        progress.verified++;
        break;
    }
  }
  return progress;
}

/**
 * The result a sign-off is addressed to, or null when this item cannot be
 * signed off yet.
 *
 * Verification takes the RESULT id, not the item id; the items endpoint embeds
 * it. Mirrors `canVerify()` in the results models: the server refuses a result
 * that is still `pending` or already `verified`.
 */
export function verifiableResultId(item: VisitItem): ObjectId | null {
  const result = item.result;
  if (item.status !== 'resulted' || !result?._id) return null;
  if (result.status === 'pending' || result.status === 'verified') return null;
  return result._id;
}

/**
 * Out-of-range readings in an item's result, critical ones counted apart —
 * what a supervisor looks at before signing. The flags are the server's.
 */
export function readingCounts(item: VisitItem): { abnormal: number; critical: number } {
  let abnormal = 0;
  let critical = 0;
  for (const reading of item.result?.items ?? []) {
    if (reading.flag === 'critical_low' || reading.flag === 'critical_high') critical++;
    else if (isAbnormalFlag(reading.flag)) abnormal++;
  }
  return { abnormal, critical };
}
