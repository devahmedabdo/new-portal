import type { ResultReferenceRange } from '@lab-shared/models';
import { referenceInline } from '@lab-shared/reports';

/**
 * A one-line rendering of a range, for tables and report rows. Falls back to
 * `displayText` when the lab configured prose instead of numbers, which is the
 * point of that field — and a banded `displayText` written over several lines
 * is joined with " / " here, since a hint under a field has one line. The
 * printed report breaks it back into lines (`referenceLines`).
 */
export function formatRange(
  range: Pick<ResultReferenceRange, 'normalFrom' | 'normalTo' | 'displayText'> | null | undefined,
): string {
  if (!range) return '';
  if (range.displayText) return referenceInline(range.displayText);

  const from = range.normalFrom;
  const to = range.normalTo;
  if (from != null && to != null) return `${from} – ${to}`;
  if (from != null) return `> ${from}`;
  if (to != null) return `< ${to}`;
  return '';
}
