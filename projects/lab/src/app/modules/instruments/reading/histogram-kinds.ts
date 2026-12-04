/**
 * Which histogram a code is — WBC, RBC, PLT — read off its code and the name
 * beside it, as the SERVER reads it (`libs/shared/src/labs/instruments/
 * instrument-histograms.ts`, `guessHistogramKind`): MIRRORED, so the analyser
 * form shows what the server will do with a message before it arrives. Change
 * a rule in both.
 */

export const HISTOGRAM_KINDS = ['wbc', 'rbc', 'plt', 'other'] as const;
export type HistogramKind = (typeof HISTOGRAM_KINDS)[number];

/** A code the analyser's settings place: in one histogram, or in none (`none` — not a histogram at all). */
export interface HistogramCode {
  code: string;
  kind: HistogramKind | 'none';
}

/** `NRBC` is not RBC: the word must start there. */
export function guessHistogramKind(code: string, name?: string): HistogramKind {
  const text = `${code} ${name ?? ''}`;
  if (/(^|[^a-z])(wbc|leu|white)/i.test(text)) return 'wbc';
  if (/(^|[^a-z])(rbc|ery|red)/i.test(text)) return 'rbc';
  if (/(^|[^a-z])(plt|thr|platelet)/i.test(text)) return 'plt';
  return 'other';
}

/** The analyser's settings first, then the guess. */
export function histogramKindOf(code: string, name: string | undefined, settings: readonly HistogramCode[]): HistogramKind | 'none' {
  const set = settings.find((entry) => entry.code.trim().toLowerCase() === code.trim().toLowerCase());
  return set ? set.kind : guessHistogramKind(code, name);
}
